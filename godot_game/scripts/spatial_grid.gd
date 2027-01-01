class_name SpatialGrid
extends Node

# Zero-Allocation Uniform 2D Spatial Hash Grid for Godot 4.8 Battle Royale ("Only Ask The Neighbours"):
# Partitions the 240m×240m Citadel into 12m×12m spatial buckets (22×22 = 484 cells) using flat
# intrusive PackedInt32Array linked lists and dirty-cell tracking (O(active_entities) reset, 0 GC!):
#   1. Dynamic Fighters Layer   — Expanding neighbor-ring nearest-target & AoE/splash radius queries
#   2. All-Combatants Layer     — 3×3 neighbor-cell crowd separation across fighters, clones & golems
#   3. Active Loot Layer        — 3×3 neighbor-cell pickup checks (no O(Loot × Fighters) full scan)
#   4. Static WFC Obstacle Grid — 3×3 neighbor-cell obstacle clearance checks
#   5. O(1) Collider Hash Map   — Direct projectile hit -> fighter/minion resolution

const CELL_SIZE := 12.0
const GRID_RES := 22
const HALF_WORLD := float(GRID_RES) * CELL_SIZE * 0.5 # 132.0m (covers full 115m Citadel + margins)
const TOTAL_CELLS := GRID_RES * GRID_RES               # 484 cells

const MAX_FIGHTERS := 32
const MAX_UNITS := 64
const MAX_LOOT := 32
const MAX_OBSTACLES := 256

# Fighter spatial layer
var _f_head := PackedInt32Array()
var _f_next := PackedInt32Array()
var _f_dirty := PackedInt32Array()
var _f_dirty_count := 0
var _fighters_ref: Array[Dictionary] = []

# Unified combatant (fighters + clones + golems) separation layer
var _u_head := PackedInt32Array()
var _u_next := PackedInt32Array()
var _u_pos_x := PackedFloat32Array()
var _u_pos_z := PackedFloat32Array()
var _u_body_id := PackedInt64Array()
var _u_dirty := PackedInt32Array()
var _u_dirty_count := 0
var _u_count := 0

# Loot spatial layer
var _l_head := PackedInt32Array()
var _l_next := PackedInt32Array()
var _l_dirty := PackedInt32Array()
var _l_dirty_count := 0
var _loot_ref: Array[Dictionary] = []

# Static WFC obstacle spatial layer
var _o_head := PackedInt32Array()
var _o_next := PackedInt32Array()
var _obs_ref: Array[Vector3] = []

# O(1) CollisionObject3D instance_id -> entity Dictionary
var _collider_map: Dictionary = {}

# Telemetry counters (verifies we ONLY ask neighbor cells, never the full map!)
var neighbor_cells_visited := 0
var candidates_tested := 0

func _init() -> void:
	_f_head.resize(TOTAL_CELLS); _f_head.fill(-1)
	_f_next.resize(MAX_FIGHTERS)
	_f_dirty.resize(MAX_FIGHTERS)

	_u_head.resize(TOTAL_CELLS); _u_head.fill(-1)
	_u_next.resize(MAX_UNITS)
	_u_pos_x.resize(MAX_UNITS)
	_u_pos_z.resize(MAX_UNITS)
	_u_body_id.resize(MAX_UNITS)
	_u_dirty.resize(MAX_UNITS)

	_l_head.resize(TOTAL_CELLS); _l_head.fill(-1)
	_l_next.resize(MAX_LOOT)
	_l_dirty.resize(MAX_LOOT)

	_o_head.resize(TOTAL_CELLS); _o_head.fill(-1)
	_o_next.resize(MAX_OBSTACLES)

func reset_telemetry() -> void:
	neighbor_cells_visited = 0
	candidates_tested = 0

func world_to_cell_x(wx: float) -> int:
	return clampi(int(floor((wx + HALF_WORLD) / CELL_SIZE)), 0, GRID_RES - 1)

func world_to_cell_z(wz: float) -> int:
	return clampi(int(floor((wz + HALF_WORLD) / CELL_SIZE)), 0, GRID_RES - 1)

func world_to_index(wx: float, wz: float) -> int:
	return world_to_cell_z(wz) * GRID_RES + world_to_cell_x(wx)

# ---------- 1. Static WFC Obstacles (Baked Once Per Map Seed) ----------

func bake_obstacles(obstacles: Array[Vector3]) -> void:
	_o_head.fill(-1)
	_obs_ref = obstacles
	var count := mini(obstacles.size(), MAX_OBSTACLES)
	for i in range(count):
		var ob := obstacles[i]
		var cidx := world_to_index(ob.x, ob.y)
		_o_next[i] = _o_head[cidx]
		_o_head[cidx] = i

# Checks ONLY the 3×3 neighbor cells around (wx, wz) for static obstacle overlap!
func has_obstacle_near(wx: float, wz: float, clearance: float) -> bool:
	var cx := world_to_cell_x(wx)
	var cz := world_to_cell_z(wz)
	var x0 := maxi(0, cx - 1)
	var x1 := mini(GRID_RES - 1, cx + 1)
	var z0 := maxi(0, cz - 1)
	var z1 := mini(GRID_RES - 1, cz + 1)

	for gz in range(z0, z1 + 1):
		var row := gz * GRID_RES
		for gx in range(x0, x1 + 1):
			neighbor_cells_visited += 1
			var idx := _o_head[row + gx]
			while idx != -1:
				candidates_tested += 1
				var ob := _obs_ref[idx]
				var r := ob.z + clearance
				var dx := wx - ob.x
				var dz := wz - ob.y
				if (dx * dx + dz * dz) < (r * r):
					return true
				idx = _o_next[idx]
	return false

# ---------- 2. Active Loot Layer (3×3 Neighbor-Only Pickup Queries) ----------

func rebuild_loot(loot_items: Array[Dictionary]) -> void:
	for d in range(_l_dirty_count):
		_l_head[_l_dirty[d]] = -1
	_l_dirty_count = 0
	_loot_ref = loot_items

	var count := mini(loot_items.size(), MAX_LOOT)
	for i in range(count):
		var item: Dictionary = loot_items[i]
		if not bool(item.get("active", false)):
			continue
		var p: Vector3 = item["pos"]
		var cidx := world_to_index(p.x, p.z)
		if _l_head[cidx] == -1:
			_l_dirty[_l_dirty_count] = cidx
			_l_dirty_count += 1
		_l_next[i] = _l_head[cidx]
		_l_head[cidx] = i

# Returns the first active loot item within pickup_radius by checking ONLY the 3×3 neighbor cells!
func pop_nearby_loot(pos: Vector3, pickup_radius: float) -> Dictionary:
	var cx := world_to_cell_x(pos.x)
	var cz := world_to_cell_z(pos.z)
	var x0 := maxi(0, cx - 1)
	var x1 := mini(GRID_RES - 1, cx + 1)
	var z0 := maxi(0, cz - 1)
	var z1 := mini(GRID_RES - 1, cz + 1)
	var r_sq := pickup_radius * pickup_radius

	for gz in range(z0, z1 + 1):
		var row := gz * GRID_RES
		for gx in range(x0, x1 + 1):
			neighbor_cells_visited += 1
			var idx := _l_head[row + gx]
			while idx != -1:
				var item: Dictionary = _loot_ref[idx]
				if bool(item.get("active", false)):
					candidates_tested += 1
					var lp: Vector3 = item["pos"]
					var dx := pos.x - lp.x
					var dz := pos.z - lp.z
					if (dx * dx + dz * dz) < r_sq:
						return item
				idx = _l_next[idx]
	return {}

# ---------- 3. Dynamic Combatants Layer (Rebuilt Once Per Physics Frame in O(N)) ----------

func rebuild_dynamic(fighters: Array[Dictionary], clones: Array[Dictionary], golems: Array[Dictionary]) -> void:
	for d in range(_f_dirty_count):
		_f_head[_f_dirty[d]] = -1
	_f_dirty_count = 0

	for d in range(_u_dirty_count):
		_u_head[_u_dirty[d]] = -1
	_u_dirty_count = 0
	_u_count = 0
	_collider_map.clear()

	_fighters_ref = fighters
	var f_lim := mini(fighters.size(), MAX_FIGHTERS)
	for i in range(f_lim):
		var f: Dictionary = fighters[i]
		if not bool(f.get("alive", false)):
			continue
		var p: Vector3 = f["pos"]
		var cidx := world_to_index(p.x, p.z)
		if _f_head[cidx] == -1:
			_f_dirty[_f_dirty_count] = cidx
			_f_dirty_count += 1
		_f_next[i] = _f_head[cidx]
		_f_head[cidx] = i

		var root_obj: Object = f.get("root", null)
		if root_obj != null:
			_collider_map[root_obj.get_instance_id()] = {"is_fighter": true, "unit": f}
		if float(f.get("dim_timer", 0.0)) <= 0.0:
			_insert_unit_point(p.x, p.z, root_obj.get_instance_id() if root_obj != null else 0)

	for pool in [clones, golems]:
		for u in pool:
			if float(u.get("hp", 0.0)) <= 0.0:
				continue
			var up: Vector3 = u["pos"]
			var u_root: Object = u.get("root", null)
			var bid := u_root.get_instance_id() if u_root != null else 0
			if u_root != null:
				_collider_map[bid] = {"is_fighter": false, "unit": u}
			_insert_unit_point(up.x, up.z, bid)

func _insert_unit_point(px: float, pz: float, body_id: int) -> void:
	if _u_count >= MAX_UNITS:
		return
	var uid := _u_count
	_u_count += 1
	_u_pos_x[uid] = px
	_u_pos_z[uid] = pz
	_u_body_id[uid] = body_id
	var cidx := world_to_index(px, pz)
	if _u_head[cidx] == -1:
		_u_dirty[_u_dirty_count] = cidx
		_u_dirty_count += 1
	_u_next[uid] = _u_head[cidx]
	_u_head[cidx] = uid

func resolve_collider(col_obj: Object) -> Dictionary:
	if col_obj == null:
		return {}
	return _collider_map.get(col_obj.get_instance_id(), {})

# Expanding Neighbor-Ring Search: checks cell ring 0 (own cell), then ring 1 (3×3 neighbors), etc.,
# stopping immediately as soon as the nearest enemy is guaranteed closer than outer rings!
func find_nearest_enemy_fighter(pos: Vector3, max_radius: float, ignore_fighter: Dictionary, include_phased := false) -> Dictionary:
	var cx := world_to_cell_x(pos.x)
	var cz := world_to_cell_z(pos.z)
	var max_ring := mini(GRID_RES - 1, int(ceil(max_radius / CELL_SIZE)))

	var best_f: Dictionary = {}
	var best_d_sq := max_radius * max_radius

	for ring in range(0, max_ring + 1):
		# Early exit: minimum possible distance to this ring's outer boundary exceeds our current best hit!
		if not best_f.is_empty():
			var min_ring_dist := float(maxi(0, ring - 1)) * CELL_SIZE
			if (min_ring_dist * min_ring_dist) > best_d_sq:
				break

		var x0 := maxi(0, cx - ring)
		var x1 := mini(GRID_RES - 1, cx + ring)
		var z0 := maxi(0, cz - ring)
		var z1 := mini(GRID_RES - 1, cz + ring)

		for gz in range(z0, z1 + 1):
			var row := gz * GRID_RES
			for gx in range(x0, x1 + 1):
				# Only visit perimeter cells of the current ring (interior rings were already visited!)
				if ring > 0 and absi(gx - cx) != ring and absi(gz - cz) != ring:
					continue
				neighbor_cells_visited += 1
				var idx := _f_head[row + gx]
				while idx != -1:
					candidates_tested += 1
					var f: Dictionary = _fighters_ref[idx]
					if f != ignore_fighter and bool(f.get("alive", false)):
						if include_phased or float(f.get("dim_timer", 0.0)) <= 0.0:
							var d_sq := pos.distance_squared_to(f["pos"])
							if d_sq < best_d_sq:
								best_d_sq = d_sq
								best_f = f
					idx = _f_next[idx]

	return best_f

# Queries ONLY the exact neighbor-cell bounding box overlapping [center - radius .. center + radius]!
func query_fighters_in_radius(center: Vector3, radius: float, ignore_fighter: Dictionary, include_phased: bool, out_results: Array[Dictionary]) -> void:
	out_results.clear()
	var x0 := world_to_cell_x(center.x - radius)
	var x1 := world_to_cell_x(center.x + radius)
	var z0 := world_to_cell_z(center.z - radius)
	var z1 := world_to_cell_z(center.z + radius)
	var r_sq := radius * radius

	for gz in range(z0, z1 + 1):
		var row := gz * GRID_RES
		for gx in range(x0, x1 + 1):
			neighbor_cells_visited += 1
			var idx := _f_head[row + gx]
			while idx != -1:
				candidates_tested += 1
				var f: Dictionary = _fighters_ref[idx]
				if f != ignore_fighter and bool(f.get("alive", false)):
					if include_phased or float(f.get("dim_timer", 0.0)) <= 0.0:
						if center.distance_squared_to(f["pos"]) <= r_sq:
							out_results.append(f)
				idx = _f_next[idx]

# Queries ONLY the 3×3 immediate neighbor cells to keep fighters, clones, and golems from overlapping!
func compute_neighbor_separation(pos: Vector3, self_body: Object, sep_radius := 2.4) -> Vector3:
	var self_id := self_body.get_instance_id() if self_body != null else -1
	var cx := world_to_cell_x(pos.x)
	var cz := world_to_cell_z(pos.z)
	var x0 := maxi(0, cx - 1)
	var x1 := mini(GRID_RES - 1, cx + 1)
	var z0 := maxi(0, cz - 1)
	var z1 := mini(GRID_RES - 1, cz + 1)
	var r_sq := sep_radius * sep_radius

	var push_x := 0.0
	var push_z := 0.0
	for gz in range(z0, z1 + 1):
		var row := gz * GRID_RES
		for gx in range(x0, x1 + 1):
			neighbor_cells_visited += 1
			var uid := _u_head[row + gx]
			while uid != -1:
				if _u_body_id[uid] != self_id:
					candidates_tested += 1
					var dx := pos.x - _u_pos_x[uid]
					var dz := pos.z - _u_pos_z[uid]
					var d2 := dx * dx + dz * dz
					if d2 > 0.0001 and d2 < r_sq:
						var d := sqrt(d2)
						var w := (sep_radius - d) / sep_radius
						push_x += (dx / d) * w
						push_z += (dz / d) * w
				uid = _u_next[uid]

	return Vector3(push_x, 0.0, push_z)
