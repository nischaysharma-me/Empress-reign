class_name WFCArena
extends Node3D

# Full Wave Function Collapse Latverian Citadel Arena for Godot 4.8.
# Direct GDScript port of src/wfc.js + src/arena.js with real Jolt StaticBody3D colliders,
# PBR carved obsidian stone & forged dark steel, floating crystals, flickering braziers,
# 4 stepped IK ramps, starfield sky dome, rising GPU embers, loot pickups, and dynamic Storm!

const ARENA_RADIUS := 115.0
const GRID_SIZE := 11
const TILE_SIZE := 16.0
const MAX_LOOT_POOL := 20

const STORM_WALL_SHADER := preload("res://shaders/storm_wall.gdshader")
const SpatialGridScript := preload("res://scripts/spatial_grid.gd")

const WFC_TILES := [
	{"id": "open",       "N": "O", "E": "O", "S": "O", "W": "O", "w": 5.5, "outer": false},
	{"id": "pillar",     "N": "O", "E": "O", "S": "O", "W": "O", "w": 2.2, "outer": false},
	{"id": "brazier",    "N": "O", "E": "O", "S": "O", "W": "O", "w": 1.4, "outer": false},
	{"id": "spire",      "N": "O", "E": "O", "S": "O", "W": "O", "w": 1.0, "outer": true},
	{"id": "road_ns",    "N": "W", "E": "O", "S": "W", "W": "O", "w": 2.4, "outer": false},
	{"id": "road_ew",    "N": "O", "E": "W", "S": "O", "W": "W", "w": 2.4, "outer": false},
	{"id": "crossroad",  "N": "W", "E": "W", "S": "W", "W": "W", "w": 1.8, "outer": false},
	{"id": "corner_ne",  "N": "W", "E": "W", "S": "O", "W": "O", "w": 1.6, "outer": false},
	{"id": "corner_es",  "N": "O", "E": "W", "S": "W", "W": "O", "w": 1.6, "outer": false},
	{"id": "corner_sw",  "N": "O", "E": "O", "S": "W", "W": "W", "w": 1.6, "outer": false},
	{"id": "corner_nw",  "N": "W", "E": "O", "S": "O", "W": "W", "w": 1.6, "outer": false},
	{"id": "arch_ns",    "N": "W", "E": "O", "S": "W", "W": "O", "w": 1.5, "outer": false},
	{"id": "arch_ew",    "N": "O", "E": "W", "S": "O", "W": "W", "w": 1.5, "outer": false},
	{"id": "wall_ns",    "N": "R", "E": "O", "S": "R", "W": "O", "w": 2.0, "outer": false},
	{"id": "wall_ew",    "N": "O", "E": "R", "S": "O", "W": "R", "w": 2.0, "outer": false},
	{"id": "wall_end_n", "N": "R", "E": "O", "S": "O", "W": "O", "w": 1.7, "outer": false},
	{"id": "wall_end_s", "N": "O", "E": "O", "S": "R", "W": "O", "w": 1.7, "outer": false},
	{"id": "wall_end_e", "N": "O", "E": "R", "S": "O", "W": "O", "w": 1.7, "outer": false},
	{"id": "wall_end_w", "N": "O", "E": "O", "S": "O", "W": "R", "w": 1.7, "outer": false}
]

var pbr: PBRLibrary
var wfc_seed := 0
var obstacles: Array[Vector3] = [] # x, z, radius (for minimap & loot clearance)
var nav_circles: Array[Vector3] = [] # exact circular collider obstacles (pillars, braziers, spires)
var nav_boxes: Array[Vector4] = []   # exact axis-aligned wall boxes (min_x, min_z, max_x, max_z)
var occluder_aabbs: Array[AABB] = [] # inset 3D opaque wall/pillar/spire/lintel boxes for Occlusion Culling
var loot_items: Array[Dictionary] = []

var storm := {
	"center": Vector2.ZERO,
	"radius": 108.0,
	"target_center": Vector2.ZERO,
	"target_radius": 68.0,
	"phase": 1,
	"state": "waiting",
	"timer": 22.0,
	"damage_per_sec": 3.5,
	"shrink_speed": 4.5
}

var _tile_by_id: Dictionary = {}
var _arch_root: Node3D
var _loot_root: Node3D
var _stone_mat: StandardMaterial3D
var _pillar_mat: StandardMaterial3D
var _steel_mat: StandardMaterial3D
var _walkway_mat: StandardMaterial3D
var _doom_glow: StandardMaterial3D
var _empress_glow: StandardMaterial3D
var _flame_doom: StandardMaterial3D
var _flame_empress: StandardMaterial3D
var _disc_doom: StandardMaterial3D
var _disc_empress: StandardMaterial3D

var _crystals: Array[Dictionary] = []
var _braziers: Array[Dictionary] = []
var _shards: Array[Dictionary] = []
var _loot_pool: Array[Dictionary] = []
var _loot_core_mats: Dictionary = {}
var _loot_ring_mats: Dictionary = {}
var _obs_grid: Node
var _storm_wall: MeshInstance3D
var _storm_edge: MeshInstance3D
var _next_ring: MeshInstance3D
var _elapsed := 0.0

func setup(pbr_lib: PBRLibrary) -> void:
	pbr = pbr_lib
	for t in WFC_TILES:
		_tile_by_id[t["id"]] = t

	_stone_mat = pbr.build_arena_stone_material(Vector3(24, 24, 1))
	_pillar_mat = pbr.build_pillar_stone_material()
	_steel_mat = pbr.build_forged_metal_material()
	_walkway_mat = pbr.build_arena_stone_material(Vector3(2, 4, 1))
	_walkway_mat.albedo_color = Color(0.55, 0.62, 0.78)
	_walkway_mat.roughness = 0.58
	_walkway_mat.metallic = 0.30

	_doom_glow = _make_glow(Color(0.153, 0.961, 0.518), 2.2)
	_empress_glow = _make_glow(Color(0.780, 0.490, 1.0), 2.1)
	_flame_doom = _make_glow(Color(0.153, 0.961, 0.518, 0.9), 2.6)
	_flame_empress = _make_glow(Color(0.780, 0.490, 1.0, 0.9), 2.6)
	_disc_doom = _make_disc(Color(0.153, 0.961, 0.518, 0.24))
	_disc_empress = _make_disc(Color(0.780, 0.490, 1.0, 0.24))

	_build_ground_and_rings()
	_build_starfield_and_embers()
	_build_horizon_shards()
	_build_storm_visuals()

	_arch_root = Node3D.new()
	_arch_root.name = "WFCArchitecture"
	add_child(_arch_root)

	_loot_root = Node3D.new()
	_loot_root.name = "LootPickups"
	add_child(_loot_root)
	_init_loot_pool()

	_obs_grid = SpatialGridScript.new()
	_obs_grid.name = "ArenaObstacleGrid"
	add_child(_obs_grid)

	regenerate_wfc(0)
	reset_storm("royale")

func _make_glow(col: Color, energy: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.emission_enabled = true
	m.emission = col
	m.emission_energy_multiplier = energy
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	if col.a < 0.99:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	return m

func _make_disc(col: Color) -> StandardMaterial3D:
	var m := _make_glow(col, 1.6)
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	return m

func _build_ground_and_rings() -> void:
	# Main Jolt StaticBody3D floor cylinder (ARENA_RADIUS = 115m)
	var gbody := StaticBody3D.new()
	gbody.name = "ArenaGround"
	gbody.collision_layer = 1
	gbody.collision_mask = 0
	gbody.position.y = -4.0
	add_child(gbody)

	var gm := MeshInstance3D.new()
	var gcyl := CylinderMesh.new()
	gcyl.top_radius = ARENA_RADIUS + 4.0
	gcyl.bottom_radius = ARENA_RADIUS + 14.0
	gcyl.height = 8.0
	gcyl.radial_segments = 64
	gm.mesh = gcyl
	gm.material_override = _stone_mat
	gbody.add_child(gm)

	var gcol := CollisionShape3D.new()
	var gshape := CylinderShape3D.new()
	gshape.radius = ARENA_RADIUS + 4.0
	gshape.height = 8.0
	gcol.shape = gshape
	gbody.add_child(gcol)

	# 28-segment physical boundary ring wall
	var wbody := StaticBody3D.new()
	wbody.name = "ArenaWall"
	wbody.collision_layer = 1
	wbody.collision_mask = 0
	add_child(wbody)
	var segs := 28
	var seg_len := (TAU * ARENA_RADIUS) / float(segs) + 1.5
	var wshape := BoxShape3D.new()
	wshape.size = Vector3(seg_len, 32.0, 2.5)
	for s in range(segs):
		var a := (float(s) / float(segs)) * TAU
		var wc := CollisionShape3D.new()
		wc.shape = wshape
		wc.position = Vector3(cos(a) * (ARENA_RADIUS + 1.2), 16.0, sin(a) * (ARENA_RADIUS + 1.2))
		wc.rotation.y = -a + PI * 0.5
		wbody.add_child(wc)

	# Concentric forged-metal rim + glowing citadel plaza rings
	var rim := MeshInstance3D.new()
	var rt := TorusMesh.new()
	rt.inner_radius = ARENA_RADIUS + 0.5
	rt.outer_radius = ARENA_RADIUS + 3.8
	rt.rings = 72
	rim.mesh = rt
	rim.material_override = _steel_mat
	rim.position.y = 0.25
	add_child(rim)

	for spec in [[4.2, 4.7, _doom_glow], [10.0, 10.65, _empress_glow], [34.0, 34.45, _doom_glow], [64.0, 64.45, _empress_glow], [92.0, 92.45, _doom_glow]]:
		var ring_m := MeshInstance3D.new()
		var ct := TorusMesh.new()
		ct.inner_radius = spec[0]
		ct.outer_radius = spec[1]
		ct.rings = 64
		ring_m.mesh = ct
		ring_m.material_override = spec[2]
		ring_m.position.y = 0.04
		add_child(ring_m)

	# 4 stepped obsidian plinths & 11-deg sloped ramps around center dais (showcases Foot IK!)
	for i in range(4):
		var a := float(i) * (PI * 0.5) + PI * 0.25
		var plat := StaticBody3D.new()
		plat.collision_layer = 1
		plat.collision_mask = 0
		plat.position = Vector3(cos(a) * 15.8, 0.35, sin(a) * 15.8)
		plat.rotation.y = -a
		add_child(plat)
		var pm := MeshInstance3D.new()
		var pbm := BoxMesh.new()
		pbm.size = Vector3(5.2, 0.70, 5.4)
		pm.mesh = pbm
		pm.material_override = _pillar_mat
		plat.add_child(pm)
		var pc := CollisionShape3D.new()
		var pbs := BoxShape3D.new()
		pbs.size = pbm.size
		pc.shape = pbs
		plat.add_child(pc)

		var ramp := StaticBody3D.new()
		ramp.collision_layer = 1
		ramp.collision_mask = 0
		ramp.position = Vector3(cos(a) * 11.6, 0.22, sin(a) * 11.6)
		ramp.rotation = Vector3(0.0, -a, 0.19)
		add_child(ramp)
		var rm := MeshInstance3D.new()
		var rbm := BoxMesh.new()
		rbm.size = Vector3(3.8, 0.44, 4.8)
		rm.mesh = rbm
		rm.material_override = _pillar_mat
		ramp.add_child(rm)
		var rc := CollisionShape3D.new()
		var rbs := BoxShape3D.new()
		rbs.size = rbm.size
		rc.shape = rbs
		ramp.add_child(rc)

func _build_starfield_and_embers() -> void:
	# 600 crisp stars via 1 MultiMesh draw call
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.instance_count = 500
	var sm := SphereMesh.new()
	sm.radius = 0.55
	sm.height = 1.1
	sm.radial_segments = 6
	sm.rings = 4
	sm.material = _make_glow(Color(0.86, 0.92, 1.0), 1.6)
	mm.mesh = sm
	var rng := RandomNumberGenerator.new()
	rng.seed = 777
	for i in range(500):
		var th := rng.randf() * TAU
		var ph := acos(rng.randf_range(0.18, 1.0))
		var r := 240.0
		var pos := Vector3(r * sin(ph) * cos(th), r * cos(ph), r * sin(ph) * sin(th))
		var sc := rng.randf_range(0.5, 1.35)
		mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3.ONE * sc), pos))
	var stars := MultiMeshInstance3D.new()
	stars.multimesh = mm
	add_child(stars)

	# Rising ambient citadel emerald embers (GPU particles!)
	var gp := GPUParticles3D.new()
	gp.amount = 140
	gp.lifetime = 6.0
	gp.preprocess = 3.0
	var quad := QuadMesh.new()
	quad.size = Vector2(0.28, 0.28)
	var qmat := _make_glow(Color(0.45, 1.0, 0.78, 0.65), 1.8)
	qmat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	quad.material = qmat
	gp.draw_pass_1 = quad
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(88.0, 1.0, 88.0)
	pm.direction = Vector3(0, 1, 0)
	pm.spread = 18.0
	pm.initial_velocity_min = 1.6
	pm.initial_velocity_max = 3.2
	pm.gravity = Vector3.ZERO
	gp.process_material = pm
	gp.position.y = 0.5
	add_child(gp)

func _build_horizon_shards() -> void:
	var s_mesh := SphereMesh.new()
	s_mesh.radius = 4.2
	s_mesh.height = 11.5
	s_mesh.radial_segments = 4
	s_mesh.rings = 2
	var rng := RandomNumberGenerator.new()
	rng.seed = 2027
	for i in range(14):
		var a := (float(i) / 14.0) * TAU
		var r := rng.randf_range(138.0, 178.0)
		var by := rng.randf_range(18.0, 52.0)
		var m := MeshInstance3D.new()
		m.mesh = s_mesh
		m.material_override = _pillar_mat
		var sc := rng.randf_range(0.85, 1.6)
		m.scale = Vector3.ONE * sc
		m.position = Vector3(cos(a) * r, by, sin(a) * r)
		add_child(m)
		_shards.append({"node": m, "base_y": by, "phase": rng.randf() * TAU})

func _build_storm_visuals() -> void:
	var storm_mat := ShaderMaterial.new()
	storm_mat.shader = STORM_WALL_SHADER
	_storm_wall = MeshInstance3D.new()
	var scyl := CylinderMesh.new()
	scyl.top_radius = 1.0
	scyl.bottom_radius = 1.0
	scyl.height = 88.0
	scyl.cap_top = false
	scyl.cap_bottom = false
	scyl.radial_segments = 64
	_storm_wall.mesh = scyl
	_storm_wall.material_override = storm_mat
	_storm_wall.position.y = 44.0
	add_child(_storm_wall)

	_storm_edge = MeshInstance3D.new()
	var se := TorusMesh.new()
	se.inner_radius = 0.985
	se.outer_radius = 1.005
	se.rings = 64
	_storm_edge.mesh = se
	_storm_edge.material_override = _make_glow(Color(0.88, 0.48, 1.0), 2.4)
	_storm_edge.position.y = 0.2
	add_child(_storm_edge)

	_next_ring = MeshInstance3D.new()
	var nr := TorusMesh.new()
	nr.inner_radius = 0.99
	nr.outer_radius = 1.003
	nr.rings = 64
	_next_ring.mesh = nr
	_next_ring.material_override = _make_glow(Color(1.0, 1.0, 1.0, 0.55), 1.4)
	_next_ring.position.y = 0.14
	add_child(_next_ring)

# ---------- Wave Function Collapse Generator ----------

func generate_wfc_grid(seed_val := 0) -> Array:
	var rng := RandomNumberGenerator.new()
	var base_seed := seed_val if seed_val > 0 else randi_range(10000, 99999)
	var center := GRID_SIZE / 2
	var dirs := [
		["N", "S", 0, -1],
		["E", "W", 1, 0],
		["S", "N", 0, 1],
		["W", "E", -1, 0]
	]
	for attempt in range(20):
		wfc_seed = base_seed + attempt * 137
		rng.seed = wfc_seed
		var wave: Array = []
		for gy in range(GRID_SIZE):
			var row: Array = []
			for gx in range(GRID_SIZE):
				var d := Vector2(gx - center, gy - center).length()
				if gx == center and gy == center:
					row.append(["crossroad"])
				elif d <= 1.65:
					row.append(["open", "road_ns", "road_ew", "brazier"])
				elif d > float(GRID_SIZE) * 0.48:
					row.append(["open"])
				else:
					var opts: Array = []
					for t in WFC_TILES:
						if not t["outer"] or d >= float(GRID_SIZE) * 0.32:
							opts.append(t["id"])
					row.append(opts)
			wave.append(row)

		var ok := true
		# Initial constraint propagation
		for gy in range(GRID_SIZE):
			for gx in range(GRID_SIZE):
				if wave[gy][gx].size() < WFC_TILES.size():
					if not _propagate(wave, gx, gy, dirs):
						ok = false
						break
			if not ok: break

		while ok:
			var bx := -1
			var by := -1
			var best_e := INF
			for gy in range(GRID_SIZE):
				for gx in range(GRID_SIZE):
					var opts: Array = wave[gy][gx]
					if opts.size() > 1:
						var e := _entropy(opts, rng)
						if e < best_e:
							best_e = e; bx = gx; by = gy
			if bx == -1: break
			wave[by][bx] = [_weighted_pick(wave[by][bx], rng)]
			ok = _propagate(wave, bx, by, dirs)

		if ok:
			var grid: Array = []
			for gy in range(GRID_SIZE):
				var r: Array = []
				for gx in range(GRID_SIZE):
					r.append(wave[gy][gx][0])
				grid.append(r)
			return grid

	# Guaranteed safe fallback
	var fb: Array = []
	for gy in range(GRID_SIZE):
		var r: Array = []
		for gx in range(GRID_SIZE):
			r.append("crossroad" if (gx == center and gy == center) else "open")
		fb.append(r)
	return fb

func _propagate(wave: Array, sx: int, sy: int, dirs: Array) -> bool:
	var q: Array = [Vector2i(sx, sy)]
	while not q.is_empty():
		var c: Vector2i = q.pop_front()
		var cur: Array = wave[c.y][c.x]
		if cur.is_empty(): return false
		for d in dirs:
			var nx: int = c.x + d[2]
			var ny: int = c.y + d[3]
			if nx < 0 or ny < 0 or nx >= GRID_SIZE or ny >= GRID_SIZE: continue
			var allowed := {}
			for tid in cur:
				allowed[_tile_by_id[tid][d[0]]] = true
			var neigh: Array = wave[ny][nx]
			var filtered: Array = []
			for tid in neigh:
				if allowed.has(_tile_by_id[tid][d[1]]):
					filtered.append(tid)
			if filtered.is_empty(): return false
			if filtered.size() < neigh.size():
				wave[ny][nx] = filtered
				q.append(Vector2i(nx, ny))
	return true

func _entropy(opts: Array, rng: RandomNumberGenerator) -> float:
	var sw := 0.0
	var swl := 0.0
	for tid in opts:
		var w: float = _tile_by_id[tid]["w"]
		sw += w
		swl += w * log(w)
	return log(sw) - swl / sw + rng.randf() * 0.001

func _weighted_pick(opts: Array, rng: RandomNumberGenerator) -> String:
	var total := 0.0
	for tid in opts: total += _tile_by_id[tid]["w"]
	var r := rng.randf() * total
	for tid in opts:
		r -= _tile_by_id[tid]["w"]
		if r <= 0.0: return tid
	return opts[opts.size() - 1]

func regenerate_wfc(seed_val := 0) -> int:
	for ch in _arch_root.get_children():
		ch.queue_free()
	obstacles.clear()
	nav_circles.clear()
	nav_boxes.clear()
	occluder_aabbs.clear()
	_crystals.clear()
	_braziers.clear()

	var grid := generate_wfc_grid(seed_val)
	var half := float(GRID_SIZE - 1) * TILE_SIZE * 0.5
	for gy in range(GRID_SIZE):
		for gx in range(GRID_SIZE):
			var tile: String = grid[gy][gx]
			var wx := float(gx) * TILE_SIZE - half
			var wz := float(gy) * TILE_SIZE - half
			if Vector2(wx, wz).length() > ARENA_RADIUS - 10.0:
				continue
			var is_doom := ((gx + gy) % 2) == 0
			match tile:
				"pillar":
					_add_pillar(wx, wz, 9.0 + float((gx * 3 + gy) % 3) * 2.2, is_doom)
				"brazier":
					_add_brazier(wx, wz, is_doom)
				"spire":
					_add_spire(wx, wz, 15.0 + float((gx + gy * 2) % 3) * 4.5, is_doom)
				"road_ns":
					_add_walkway(wx, wz, 5.2, TILE_SIZE)
				"road_ew":
					_add_walkway(wx, wz, TILE_SIZE, 5.2)
				"crossroad":
					_add_walkway(wx, wz, 5.4, TILE_SIZE)
					_add_walkway(wx, wz, TILE_SIZE, 5.4)
				"corner_ne":
					_add_walkway(wx, wz - TILE_SIZE * 0.25, 5.2, TILE_SIZE * 0.5 + 2.6)
					_add_walkway(wx + TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5 + 2.6, 5.2)
				"corner_es":
					_add_walkway(wx, wz + TILE_SIZE * 0.25, 5.2, TILE_SIZE * 0.5 + 2.6)
					_add_walkway(wx + TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5 + 2.6, 5.2)
				"corner_sw":
					_add_walkway(wx, wz + TILE_SIZE * 0.25, 5.2, TILE_SIZE * 0.5 + 2.6)
					_add_walkway(wx - TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5 + 2.6, 5.2)
				"corner_nw":
					_add_walkway(wx, wz - TILE_SIZE * 0.25, 5.2, TILE_SIZE * 0.5 + 2.6)
					_add_walkway(wx - TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5 + 2.6, 5.2)
				"arch_ns":
					_add_walkway(wx, wz, 5.2, TILE_SIZE)
					_add_arch(wx, wz, true, is_doom)
				"arch_ew":
					_add_walkway(wx, wz, TILE_SIZE, 5.2)
					_add_arch(wx, wz, false, is_doom)
				"wall_ns":
					_add_wall(wx, wz, TILE_SIZE, true)
				"wall_ew":
					_add_wall(wx, wz, TILE_SIZE, false)
				"wall_end_n":
					_add_wall(wx, wz - TILE_SIZE * 0.25, TILE_SIZE * 0.5, true)
					_add_pillar(wx, wz, 5.8, is_doom)
				"wall_end_s":
					_add_wall(wx, wz + TILE_SIZE * 0.25, TILE_SIZE * 0.5, true)
					_add_pillar(wx, wz, 5.8, is_doom)
				"wall_end_e":
					_add_wall(wx + TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5, false)
					_add_pillar(wx, wz, 5.8, is_doom)
				"wall_end_w":
					_add_wall(wx - TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5, false)
					_add_pillar(wx, wz, 5.8, is_doom)
	if _obs_grid != null:
		_obs_grid.bake_obstacles(obstacles)
	return wfc_seed

func _add_walkway(x: float, z: float, w: float, d: float) -> void:
	var m := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(w, 0.08, d)
	m.mesh = bm
	m.material_override = _walkway_mat
	m.position = Vector3(x, -0.02, z) # flush with floor so boots never sink
	_arch_root.add_child(m)

func _add_pillar(x: float, z: float, h: float, is_doom: bool) -> void:
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = Vector3(x, 0.0, z)
	_arch_root.add_child(body)

	var col := CollisionShape3D.new()
	var cs := CylinderShape3D.new()
	cs.radius = 1.65
	cs.height = h + 1.2
	col.shape = cs
	col.position.y = (h + 1.2) * 0.5
	body.add_child(col)

	var base := MeshInstance3D.new()
	var bbm := BoxMesh.new()
	bbm.size = Vector3(3.2, 1.1, 3.2)
	base.mesh = bbm
	base.material_override = _steel_mat
	base.position.y = 0.55
	base.visibility_range_end = 98.0
	base.visibility_range_end_margin = 6.0
	body.add_child(base)

	var shaft := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 1.05
	cyl.bottom_radius = 1.38
	cyl.height = h
	cyl.radial_segments = 6
	shaft.mesh = cyl
	shaft.material_override = _pillar_mat
	shaft.position.y = h * 0.5 + 1.0
	body.add_child(shaft)

	var band := MeshInstance3D.new()
	var bc := CylinderMesh.new()
	bc.top_radius = 1.22
	bc.bottom_radius = 1.22
	bc.height = 0.36
	bc.radial_segments = 6
	band.mesh = bc
	band.material_override = _doom_glow if is_doom else _empress_glow
	band.position.y = h * 0.68
	band.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	band.visibility_range_end = 92.0
	band.visibility_range_end_margin = 6.0
	body.add_child(band)

	var crys := MeshInstance3D.new()
	var cm := SphereMesh.new()
	cm.radius = 0.66
	cm.height = 1.32
	cm.radial_segments = 4
	cm.rings = 2
	crys.mesh = cm
	crys.material_override = _doom_glow if is_doom else _empress_glow
	crys.position.y = h + 2.2
	crys.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	crys.visibility_range_end = 104.0
	crys.visibility_range_end_margin = 6.0
	body.add_child(crys)
	_crystals.append({"node": crys, "base_y": h + 2.2, "phase": (x + z) * 0.2})

	obstacles.append(Vector3(x, z, 1.9))
	nav_circles.append(Vector3(x, z, 1.65))
	_attach_box_occluder(body, Vector3(0.0, (h + 0.85) * 0.5, 0.0), Vector3(1.26, h + 0.85, 1.26), Vector3(x, 0.0, z))

func _add_brazier(x: float, z: float, is_doom: bool) -> void:
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = Vector3(x, 0.0, z)
	_arch_root.add_child(body)

	var col := CollisionShape3D.new()
	var cs := CylinderShape3D.new()
	cs.radius = 1.0
	cs.height = 2.2
	col.shape = cs
	col.position.y = 1.1
	body.add_child(col)

	var ped := MeshInstance3D.new()
	var pc := CylinderMesh.new()
	pc.top_radius = 0.65
	pc.bottom_radius = 0.92
	pc.height = 1.5
	pc.radial_segments = 6
	ped.mesh = pc
	ped.material_override = _steel_mat
	ped.position.y = 0.75
	body.add_child(ped)

	var flame := MeshInstance3D.new()
	var fc := CylinderMesh.new()
	fc.top_radius = 0.05
	fc.bottom_radius = 0.55
	fc.height = 1.4
	fc.radial_segments = 6
	flame.mesh = fc
	flame.material_override = _flame_doom if is_doom else _flame_empress
	flame.position.y = 2.0
	flame.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	flame.visibility_range_end = 76.0
	flame.visibility_range_end_margin = 6.0
	body.add_child(flame)

	var disc := MeshInstance3D.new()
	var dm := CylinderMesh.new()
	dm.top_radius = 2.8
	dm.bottom_radius = 2.8
	dm.height = 0.02
	dm.radial_segments = 20
	disc.mesh = dm
	disc.material_override = _disc_doom if is_doom else _disc_empress
	disc.position.y = 0.05
	disc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	disc.visibility_range_end = 70.0
	disc.visibility_range_end_margin = 6.0
	body.add_child(disc)

	_braziers.append({"flame": flame, "phase": randf() * 10.0})
	obstacles.append(Vector3(x, z, 1.15))
	nav_circles.append(Vector3(x, z, 1.05))

func _add_spire(x: float, z: float, h: float, is_doom: bool) -> void:
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = Vector3(x, 0.0, z)
	_arch_root.add_child(body)

	var col := CollisionShape3D.new()
	var cs := CylinderShape3D.new()
	cs.radius = 2.5
	cs.height = h
	col.shape = cs
	col.position.y = h * 0.5
	body.add_child(col)

	var cone := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.15
	cm.bottom_radius = 3.1
	cm.height = h
	cm.radial_segments = 5
	cone.mesh = cm
	cone.material_override = _steel_mat
	cone.position.y = h * 0.5
	body.add_child(cone)

	var crys := MeshInstance3D.new()
	var cr := SphereMesh.new()
	cr.radius = 1.0
	cr.height = 2.0
	cr.radial_segments = 4
	cr.rings = 2
	crys.mesh = cr
	crys.material_override = _doom_glow if is_doom else _empress_glow
	crys.position.y = h + 2.3
	body.add_child(crys)
	_crystals.append({"node": crys, "base_y": h + 2.3, "phase": x + z})
	obstacles.append(Vector3(x, z, 2.8))
	nav_circles.append(Vector3(x, z, 2.55))
	_attach_box_occluder(body, Vector3(0.0, h * 0.26, 0.0), Vector3(2.1, h * 0.52, 2.1), Vector3(x, 0.0, z))

func _add_wall(x: float, z: float, length: float, is_ns: bool, h := 4.6) -> void:
	var w := 2.4 if is_ns else length
	var d := length if is_ns else 2.4
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = Vector3(x, 0.0, z)
	_arch_root.add_child(body)

	var col := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(w, h + 0.4, d)
	col.shape = bs
	col.position.y = (h + 0.4) * 0.5
	body.add_child(col)

	var wall := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(w, h, d)
	wall.mesh = bm
	wall.material_override = _pillar_mat
	wall.position.y = h * 0.5
	body.add_child(wall)

	var cap := MeshInstance3D.new()
	var cm := BoxMesh.new()
	cm.size = Vector3(w + 0.45, 0.42, d + 0.45)
	cap.mesh = cm
	cap.material_override = _steel_mat
	cap.position.y = h + 0.2
	cap.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cap.visibility_range_end = 88.0
	cap.visibility_range_end_margin = 6.0
	body.add_child(cap)
	obstacles.append(Vector3(x, z, maxf(w, d) * 0.42))
	nav_boxes.append(Vector4(x - w * 0.5, z - d * 0.5, x + w * 0.5, z + d * 0.5))
	var ow := maxf(0.4, w - 0.16)
	var oh := maxf(0.4, h - 0.08)
	var od := maxf(0.4, d - 0.16)
	_attach_box_occluder(body, Vector3(0.0, oh * 0.5, 0.0), Vector3(ow, oh, od), Vector3(x, 0.0, z))

func _add_arch(x: float, z: float, is_ns: bool, is_doom: bool) -> void:
	var span := 10.5
	var h := 9.2
	_add_pillar(x - (span * 0.5 if is_ns else 0.0), z - (0.0 if is_ns else span * 0.5), h, is_doom)
	_add_pillar(x + (span * 0.5 if is_ns else 0.0), z + (0.0 if is_ns else span * 0.5), h, is_doom)
	var lintel := MeshInstance3D.new()
	var bm := BoxMesh.new()
	var lw := span + 2.4 if is_ns else 2.6
	var ld := 2.6 if is_ns else span + 2.4
	bm.size = Vector3(lw, 1.5, ld)
	lintel.mesh = bm
	lintel.material_override = _steel_mat
	lintel.position = Vector3(x, h + 0.9, z)
	_arch_root.add_child(lintel)
	_attach_box_occluder(_arch_root, Vector3(x, h + 0.9, z), Vector3(lw - 0.16, 1.34, ld - 0.16), Vector3.ZERO)

func _attach_box_occluder(parent: Node3D, local_center: Vector3, box_size: Vector3, parent_world_offset: Vector3) -> void:
	var occ_inst := OccluderInstance3D.new()
	var box_occ := BoxOccluder3D.new()
	box_occ.size = box_size
	occ_inst.occluder = box_occ
	occ_inst.position = local_center
	parent.add_child(occ_inst)
	var world_center := parent_world_offset + local_center
	occluder_aabbs.append(AABB(world_center - box_size * 0.5, box_size))

# ---------- Pooled Loot Pickups (Built Once, Reused Every Match!) ----------

func _init_loot_pool() -> void:
	var types := [
		["heal", Color(0.153, 0.961, 0.518)],
		["shield", Color(0.298, 0.788, 0.941)],
		["power", Color(1.0, 0.820, 0.400)]
	]
	for t in types:
		_loot_core_mats[t[0]] = _make_glow(t[1], 2.2)
		_loot_ring_mats[t[0]] = _make_glow(t[1], 1.6)

	var shared_sm := SphereMesh.new()
	shared_sm.radius = 0.65
	shared_sm.height = 1.3
	shared_sm.radial_segments = 4
	shared_sm.rings = 2

	var shared_tm := TorusMesh.new()
	shared_tm.inner_radius = 0.98
	shared_tm.outer_radius = 1.12
	shared_tm.rings = 24

	for i in range(MAX_LOOT_POOL):
		var g := Node3D.new()
		g.name = "PooledLoot_%d" % i
		g.visible = false
		var core := MeshInstance3D.new()
		core.mesh = shared_sm
		core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		core.visibility_range_end = 112.0
		core.visibility_range_end_margin = 6.0
		g.add_child(core)
		var ring := MeshInstance3D.new()
		ring.mesh = shared_tm
		ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ring.visibility_range_end = 62.0
		ring.visibility_range_end_margin = 5.0
		g.add_child(ring)
		_loot_root.add_child(g)
		_loot_pool.append({
			"node": g,
			"core": core,
			"ring": ring,
			"type": "heal",
			"color": Color.WHITE,
			"pos": Vector3.ZERO,
			"phase": 0.0,
			"active": false
		})

func spawn_loot(count := 16) -> void:
	loot_items.clear()
	for slot in _loot_pool:
		slot["active"] = false
		(slot["node"] as Node3D).visible = false

	var types := [
		["heal", Color(0.153, 0.961, 0.518)],
		["shield", Color(0.298, 0.788, 0.941)],
		["power", Color(1.0, 0.820, 0.400)]
	]
	var limit := mini(count, _loot_pool.size())
	for i in range(limit):
		var t: Array = types[i % types.size()]
		var pos := Vector3.ZERO
		for _try in range(20):
			var a := randf() * TAU
			var r := randf_range(14.0, 82.0)
			var cx := cos(a) * r
			var cz := sin(a) * r
			var blocked: bool = _obs_grid.has_obstacle_near(cx, cz, 2.4) if _obs_grid != null else false
			if not blocked:
				pos = Vector3(cx, 1.3, cz)
				break
		if pos == Vector3.ZERO:
			continue
		var slot: Dictionary = _loot_pool[i]
		var kind := String(t[0])
		var col: Color = t[1]
		var g: Node3D = slot["node"]
		var core: MeshInstance3D = slot["core"]
		var ring: MeshInstance3D = slot["ring"]
		g.position = pos
		g.rotation = Vector3.ZERO
		ring.rotation = Vector3.ZERO
		core.material_override = _loot_core_mats[kind]
		ring.material_override = _loot_ring_mats[kind]
		g.visible = true
		slot["type"] = kind
		slot["color"] = col
		slot["pos"] = pos
		slot["phase"] = randf() * TAU
		slot["active"] = true
		loot_items.append(slot)

# ---------- Storm & Ambient Animation ----------

func reset_storm(mode: String) -> void:
	storm["phase"] = 1
	storm["state"] = "waiting"
	storm["center"] = Vector2.ZERO
	storm["radius"] = ARENA_RADIUS + 8.0 if mode == "practice" else (58.0 if mode == "duel" else 108.0)
	storm["timer"] = 18.0 if mode == "duel" else 22.0
	storm["damage_per_sec"] = 0.0 if mode == "practice" else (5.0 if mode == "duel" else 3.5)
	if mode == "practice":
		storm["target_center"] = Vector2.ZERO
		storm["target_radius"] = storm["radius"]
	else:
		_pick_next_zone(mode == "duel")
	_sync_storm_meshes()

func _pick_next_zone(is_duel: bool) -> void:
	var radii: Array = [34.0, 18.0, 8.0, 2.0] if is_duel else [70.0, 44.0, 24.0, 10.0, 2.0]
	var idx := mini(int(storm["phase"]) - 1, radii.size() - 1)
	var nr: float = radii[idx]
	var max_off := maxf(0.0, (float(storm["radius"]) - nr) * 0.45)
	var a := randf() * TAU
	var d := randf() * max_off
	storm["target_radius"] = nr
	storm["target_center"] = (storm["center"] as Vector2) + Vector2(cos(a) * d, sin(a) * d)
	storm["shrink_speed"] = maxf(2.2, (float(storm["radius"]) - nr) / 14.0)

func _sync_storm_meshes() -> void:
	var c: Vector2 = storm["center"]
	var r: float = storm["radius"]
	var tc: Vector2 = storm["target_center"]
	var tr: float = storm["target_radius"]
	_storm_wall.position = Vector3(c.x, 44.0, c.y)
	_storm_wall.scale = Vector3(r, 1.0, r)
	_storm_edge.position = Vector3(c.x, 0.2, c.y)
	_storm_edge.scale = Vector3(r, 1.0, r)
	_next_ring.position = Vector3(tc.x, 0.14, tc.y)
	_next_ring.scale = Vector3(tr, 1.0, tr)

func tick(dt: float, mode: String, cam_pos := Vector3.ZERO, frustum = null) -> void:
	_elapsed += dt
	var prop_lod_dist_sq := 68.0 * 68.0
	for c in _crystals:
		var n: Node3D = c["node"]
		var gp := n.global_position
		if gp.distance_squared_to(cam_pos) <= prop_lod_dist_sq:
			if frustum != null and not bool(frustum.is_sphere_visible(gp, 1.8)):
				frustum.culled_props += 1
				continue
			if frustum != null: frustum.visible_props += 1
			n.position.y = float(c["base_y"]) + sin(_elapsed * 1.9 + float(c["phase"])) * 0.45
			n.rotation.y += dt * 0.85
	for b in _braziers:
		var f: Node3D = b["flame"]
		var gp := f.global_position
		if gp.distance_squared_to(cam_pos) <= prop_lod_dist_sq:
			if frustum != null and not bool(frustum.is_sphere_visible(gp, 1.6)):
				frustum.culled_props += 1
				continue
			if frustum != null: frustum.visible_props += 1
			var fl := 0.85 + sin(_elapsed * 9.5 + float(b["phase"])) * 0.22
			f.scale = Vector3(fl, 0.9 + sin(_elapsed * 12.0 + float(b["phase"])) * 0.25, fl)
	for s in _shards:
		var sn: Node3D = s["node"]
		if frustum != null and not bool(frustum.is_sphere_visible(sn.global_position, 14.0)):
			frustum.culled_props += 1
			continue
		if frustum != null: frustum.visible_props += 1
		sn.position.y = float(s["base_y"]) + sin(_elapsed * 0.42 + float(s["phase"])) * 1.8
		sn.rotation.y += dt * 0.12
	for l in loot_items:
		if not l["active"]: continue
		var ln: Node3D = l["node"]
		var lp: Vector3 = l["pos"]
		if lp.distance_squared_to(cam_pos) <= prop_lod_dist_sq:
			if frustum != null and not bool(frustum.is_sphere_visible(lp, 1.8)):
				frustum.culled_props += 1
				continue
			if frustum != null: frustum.visible_props += 1
			ln.position.y = 1.35 + sin(_elapsed * 2.6 + float(l["phase"])) * 0.24
			ln.rotation.y += dt * 1.4
			(l["ring"] as Node3D).rotation.x += dt * 2.2

	if mode == "practice": return
	var timer: float = storm["timer"]
	if storm["state"] == "waiting":
		timer -= dt
		storm["timer"] = timer
		if timer <= 0.0:
			storm["state"] = "shrinking"
	else:
		var r: float = storm["radius"]
		var tr: float = storm["target_radius"]
		var diff := r - tr
		if diff > 0.2:
			var step := minf(diff, float(storm["shrink_speed"]) * dt)
			var ratio := step / diff
			storm["radius"] = r - step
			storm["center"] = (storm["center"] as Vector2).lerp(storm["target_center"], ratio)
		else:
			storm["phase"] = int(storm["phase"]) + 1
			storm["state"] = "waiting"
			storm["timer"] = 14.0
			storm["damage_per_sec"] = float(storm["damage_per_sec"]) + 2.0
			_pick_next_zone(mode == "duel")
		_sync_storm_meshes()

func is_outside_storm(pos: Vector3) -> bool:
	var c: Vector2 = storm["center"]
	return Vector2(pos.x - c.x, pos.z - c.y).length() > float(storm["radius"])
