class_name WFCArena
extends Node3D

# Full Jolt-Physics Destructible & Elemental Wave Function Collapse Latverian Citadel Arena (Godot 4.8):
# Every architectural & landscape item (Walls, Pillars, Spires, Arch Lintels, Braziers, Plinths, Ramps,
# Walkway Slabs, and 24 Dynamic Jolt Monolith Crates) supports:
#  - 4-Tier Structural Integrity: INTACT -> CRACKED -> DEVASTATED -> DESTROYED (with live nav & occluder updates!)
#  - 3 Elemental Transformations via per-instance GPU uniforms:
#      * MOLTEN BY LAVA   (glowing magma fissures, thermal vertex sag, molten Jolt boulders & burning lava pools)
#      * FROZEN           (glacial sapphire ice crust, brittle 1.6x shatter bonus, slick sliding ice patches & ice shards)
#      * LIGHTNING STRUCK (branching high-voltage Lichtenberg arcs, sky-bolt strikes, conductive chain-lightning & shrapnel)
#  - Zero-spike pre-allocated pool of 96 Jolt RigidBody3D fracture debris chunks & 18 floor elemental hazard zones!

const ARENA_RADIUS := 115.0
const GRID_SIZE := 11
const TILE_SIZE := 16.0
const MAX_LOOT_POOL := 20
const MAX_JOLT_PROPS := 24
const MAX_JOLT_DEBRIS := 96
const MAX_GROUND_ZONES := 18
const PARK_POS := Vector3(0.0, -330.0, 0.0)

const STORM_WALL_SHADER := preload("res://shaders/storm_wall.gdshader")
const SpatialGridScript := preload("res://scripts/spatial_grid.gd")
const CitadelTerrainScript := preload("res://scripts/citadel_terrain.gd")
const IslandOfTimeScript := preload("res://scripts/island_of_time.gd")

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
var obstacles: Array[Vector3] = []   # x, z, radius (minimap & loot clearance)
var nav_circles: Array[Vector3] = [] # active circular colliders (pillars, braziers, spires)
var nav_boxes: Array[Vector4] = []   # active axis-aligned wall boxes (min_x, min_z, max_x, max_z)
var occluder_aabbs: Array[AABB] = [] # active opaque wall/pillar/spire/lintel boxes for Occlusion Culler
var loot_items: Array[Dictionary] = []

# Destructible Jolt Architecture & Landscape State
var destructibles: Array[Dictionary] = []
var _body_to_item: Dictionary = {}   # collider_instance_id -> Dictionary
var _prop_pool: Array[Dictionary] = []
var _debris_pool: Array[Dictionary] = []
var _debris_cursor := 0
var _active_debris := 0
var _ground_zones: Array[Dictionary] = []
var _zone_cursor := 0
var _topology_dirty := false
var _ground_body_id := 0

# Telemetry counters (used by HUD & automated Vulkan verification)
var cracked_count := 0
var devastated_count := 0
var destroyed_count := 0
var molten_count := 0
var frozen_count := 0
var lightning_struck_count := 0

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

var active_map := "citadel" # citadel | island_of_time
var island: Node3D = null
var _citadel_ground_body: StaticBody3D
var _citadel_wall_body: StaticBody3D
var _citadel_rings_root: Node3D
var _citadel_sky_root: Node3D
var _citadel_shards_root: Node3D

var _tile_by_id: Dictionary = {}
var _terrain: Node = null
var _ground_mesh: MeshInstance3D = null
var _arch_root: Node3D
var _dynamic_root: Node3D
var _loot_root: Node3D
var _stone_mat: StandardMaterial3D
var _pillar_mat: StandardMaterial3D
var _steel_mat: StandardMaterial3D
var _dest_stone_mat: ShaderMaterial
var _dest_steel_mat: ShaderMaterial
var _dest_walkway_mat: ShaderMaterial
var _lava_zone_mat: StandardMaterial3D
var _ice_zone_mat: StandardMaterial3D
var _shock_zone_mat: StandardMaterial3D
var _doom_glow: StandardMaterial3D
var _empress_glow: StandardMaterial3D
var _flame_doom: StandardMaterial3D
var _flame_empress: StandardMaterial3D
var _flame_ice: StandardMaterial3D
var _flame_lava: StandardMaterial3D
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

func setup(pbr_lib: PBRLibrary, existing_terrain: Node3D = null, existing_island_terrain: Node3D = null) -> void:
	pbr = pbr_lib
	for t in WFC_TILES:
		_tile_by_id[t["id"]] = t

	_stone_mat = pbr.build_arena_stone_material()
	_pillar_mat = pbr.build_pillar_stone_material()
	_steel_mat = pbr.build_forged_metal_material()
	_dest_stone_mat = pbr.build_destructible_arena_material("pillar")
	_dest_steel_mat = pbr.build_destructible_arena_material("steel")
	_dest_walkway_mat = pbr.build_destructible_arena_material("walkway")

	_lava_zone_mat = pbr.build_molten_lava_pbr_material()
	_ice_zone_mat = StandardMaterial3D.new()
	_ice_zone_mat.albedo_color = Color(0.46, 0.86, 1.0, 0.82)
	_ice_zone_mat.roughness = 0.06
	_ice_zone_mat.metallic = 0.18
	_ice_zone_mat.clearcoat_enabled = true
	_ice_zone_mat.clearcoat = 0.95
	_ice_zone_mat.emission_enabled = true
	_ice_zone_mat.emission = Color(0.24, 0.76, 1.0)
	_ice_zone_mat.emission_energy_multiplier = 0.85
	_ice_zone_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	_shock_zone_mat = _make_disc(Color(0.68, 0.42, 1.0, 0.55))

	_doom_glow = _make_glow(Color(0.153, 0.961, 0.518), 2.2)
	_empress_glow = _make_glow(Color(0.780, 0.490, 1.0), 2.1)
	_flame_doom = _make_glow(Color(0.153, 0.961, 0.518, 0.9), 2.6)
	_flame_empress = _make_glow(Color(0.780, 0.490, 1.0, 0.9), 2.6)
	_flame_ice = _make_glow(Color(0.42, 0.88, 1.0, 0.92), 2.2)
	_flame_lava = _make_glow(Color(1.0, 0.42, 0.04, 0.94), 3.1)
	_disc_doom = _make_disc(Color(0.153, 0.961, 0.518, 0.24))
	_disc_empress = _make_disc(Color(0.780, 0.490, 1.0, 0.24))

	_build_ground_and_rings()
	_terrain = CitadelTerrainScript.new()
	_terrain.name = "CitadelTerrain"
	add_child(_terrain)
	var has_terrain: bool = _terrain.setup(pbr, existing_terrain)
	if has_terrain and _ground_mesh != null:
		# Terrain3D renders the 512x512 landscape surface; keep ArenaGround's Jolt safety slab right beneath y=0!
		_ground_mesh.visible = false
	_build_starfield_and_embers()
	_build_horizon_shards()
	_build_storm_visuals()

	_arch_root = Node3D.new()
	_arch_root.name = "WFCArchitecture"
	add_child(_arch_root)

	_dynamic_root = Node3D.new()
	_dynamic_root.name = "JoltArenaPools"
	add_child(_dynamic_root)
	_init_jolt_prop_pool()
	_init_jolt_debris_pool()
	_init_ground_zone_pool()

	_loot_root = Node3D.new()
	_loot_root.name = "LootPickups"
	add_child(_loot_root)
	_init_loot_pool()

	_obs_grid = SpatialGridScript.new()
	_obs_grid.name = "ArenaObstacleGrid"
	add_child(_obs_grid)

	regenerate_wfc(0)
	reset_storm("royale")

	island = IslandOfTimeScript.new()
	island.name = "IslandOfTime"
	add_child(island)
	island.call("setup", pbr_lib, existing_island_terrain)
	island.call("set_active", false)

func set_active_map(map_id: String) -> void:
	active_map = map_id
	var is_citadel := (map_id == "citadel")

	if _citadel_ground_body != null:
		_citadel_ground_body.collision_layer = 1 if is_citadel else 0
	if _citadel_wall_body != null:
		_citadel_wall_body.collision_layer = 1 if is_citadel else 0
	if _citadel_rings_root != null:
		_citadel_rings_root.visible = is_citadel
	if _citadel_sky_root != null:
		_citadel_sky_root.visible = is_citadel
	if _citadel_shards_root != null:
		_citadel_shards_root.visible = is_citadel
	if _arch_root != null:
		_arch_root.visible = is_citadel
		_set_collisions_recursive(_arch_root, 1 if is_citadel else 0)
	if _dynamic_root != null:
		if not is_citadel:
			_park_all_dynamic_pools()
		_dynamic_root.visible = is_citadel
	if _terrain != null:
		_terrain.call("set_active", is_citadel)
	if island != null:
		island.call("set_active", not is_citadel)

func _set_collisions_recursive(node: Node, layer: int) -> void:
	if node is CollisionObject3D:
		(node as CollisionObject3D).collision_layer = layer
	for ch in node.get_children():
		_set_collisions_recursive(ch, layer)

func get_map_radius() -> float:
	return 185.0 if active_map == "island_of_time" else ARENA_RADIUS

func get_ground_height(x: float, z: float) -> float:
	if active_map == "island_of_time" and island != null:
		return float(island.call("sample_height", x, z))
	return 0.0

func get_practice_spawn() -> Dictionary:
	if active_map == "island_of_time" and island != null:
		return island.call("get_spawn_point", "practice")
	return {"pos": Vector3(0.0, 0.1, 14.0), "yaw": 0.0}

func get_poi_markers() -> Array:
	if active_map == "island_of_time" and island != null:
		return island.get("poi_markers")
	return []

static func classify_arena_element(raw_elem: String) -> String:
	match raw_elem:
		"magma", "fire", "plasma_beam", "unibeam", "rune":
			return "lava"
		"cryo", "ice", "phase":
			return "ice"
		"lightning", "spatial", "siege", "venom", "holy", "slash":
			return "lightning"
		_:
			return "lava"

func consume_topology_dirty() -> bool:
	if not _topology_dirty:
		return false
	_topology_dirty = false
	return true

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
	_citadel_ground_body = gbody
	_ground_body_id = gbody.get_instance_id()

	var gm := MeshInstance3D.new()
	_ground_mesh = gm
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
	_citadel_wall_body = wbody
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
	_citadel_rings_root = Node3D.new()
	_citadel_rings_root.name = "CitadelRings"
	add_child(_citadel_rings_root)
	var rim := MeshInstance3D.new()
	var rt := TorusMesh.new()
	rt.inner_radius = ARENA_RADIUS + 0.5
	rt.outer_radius = ARENA_RADIUS + 3.8
	rt.rings = 72
	rim.mesh = rt
	rim.material_override = _steel_mat
	rim.position.y = 0.25
	_citadel_rings_root.add_child(rim)

	for spec in [[4.2, 4.7, _doom_glow], [10.0, 10.65, _empress_glow], [34.0, 34.45, _doom_glow], [64.0, 64.45, _empress_glow], [92.0, 92.45, _doom_glow]]:
		var ring_m := MeshInstance3D.new()
		var ct := TorusMesh.new()
		ct.inner_radius = spec[0]
		ct.outer_radius = spec[1]
		ct.rings = 64
		ring_m.mesh = ct
		ring_m.material_override = spec[2]
		ring_m.position.y = 0.04
		_citadel_rings_root.add_child(ring_m)

# ---------- Pre-Allocated Jolt RigidBody3D Props, Debris & Ground Hazards ----------

func _init_jolt_prop_pool() -> void:
	var box_mesh := BoxMesh.new()
	box_mesh.size = Vector3.ONE
	var band_mesh := BoxMesh.new()
	band_mesh.size = Vector3(1.04, 0.16, 1.04)

	for i in range(MAX_JOLT_PROPS):
		var rb := RigidBody3D.new()
		rb.name = "JoltCitadelBlock_%d" % i
		rb.collision_layer = 0
		rb.collision_mask = 0
		rb.continuous_cd = true
		rb.mass = 28.0
		rb.linear_damp = 0.25
		rb.angular_damp = 0.30
		var pmat := PhysicsMaterial.new()
		pmat.friction = 0.65
		pmat.bounce = 0.22
		rb.physics_material_override = pmat
		rb.freeze = true
		rb.visible = false
		rb.position = PARK_POS

		var col := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3.ONE
		col.shape = bs
		rb.add_child(col)

		var mi := MeshInstance3D.new()
		mi.mesh = box_mesh
		mi.material_override = _dest_stone_mat if (i % 3 != 0) else _dest_steel_mat
		rb.add_child(mi)

		var band := MeshInstance3D.new()
		band.mesh = band_mesh
		band.material_override = _doom_glow if (i % 2 == 0) else _empress_glow
		band.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		rb.add_child(band)

		_dynamic_root.add_child(rb)
		_prop_pool.append({
			"rb": rb,
			"shape": bs,
			"mesh": mi,
			"band": band,
			"pmat": pmat,
			"size": Vector3.ONE
		})

func _init_jolt_debris_pool() -> void:
	var block_mesh := BoxMesh.new()
	block_mesh.size = Vector3.ONE
	var shard_mesh := CylinderMesh.new()
	shard_mesh.top_radius = 0.14
	shard_mesh.bottom_radius = 0.52
	shard_mesh.height = 1.0
	shard_mesh.radial_segments = 5

	for i in range(MAX_JOLT_DEBRIS):
		var rb := RigidBody3D.new()
		rb.name = "JoltFractureChunk_%d" % i
		rb.collision_layer = 0
		rb.collision_mask = 0
		rb.mass = 12.0
		rb.linear_damp = 0.22
		rb.angular_damp = 0.28
		var pmat := PhysicsMaterial.new()
		pmat.friction = 0.60
		pmat.bounce = 0.26
		rb.physics_material_override = pmat
		rb.freeze = true
		rb.visible = false
		rb.position = PARK_POS

		var col := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(0.55, 0.55, 0.55)
		col.shape = bs
		rb.add_child(col)

		var mi := MeshInstance3D.new()
		mi.mesh = block_mesh if (i % 2 == 0) else shard_mesh
		mi.material_override = _dest_stone_mat
		rb.add_child(mi)

		_dynamic_root.add_child(rb)
		_debris_pool.append({
			"active": false,
			"rb": rb,
			"shape": bs,
			"mesh": mi,
			"pmat": pmat,
			"block_mesh": block_mesh,
			"shard_mesh": shard_mesh,
			"base_scale": Vector3.ONE,
			"life": 0.0,
			"max_life": 9.0
		})

func _init_ground_zone_pool() -> void:
	var disc_m := CylinderMesh.new()
	disc_m.top_radius = 1.0
	disc_m.bottom_radius = 1.05
	disc_m.height = 0.09
	disc_m.radial_segments = 24

	var rim_m := TorusMesh.new()
	rim_m.inner_radius = 0.90
	rim_m.outer_radius = 1.06
	rim_m.rings = 24
	rim_m.ring_segments = 6

	for i in range(MAX_GROUND_ZONES):
		var root := Node3D.new()
		root.name = "GroundHazardZone_%d" % i
		root.visible = false
		root.position = PARK_POS

		var disc := MeshInstance3D.new()
		disc.mesh = disc_m
		disc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(disc)

		var rim := MeshInstance3D.new()
		rim.mesh = rim_m
		rim.position.y = 0.04
		rim.material_override = _dest_stone_mat
		rim.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(rim)

		_dynamic_root.add_child(root)
		_ground_zones.append({
			"active": false,
			"root": root,
			"disc": disc,
			"rim": rim,
			"element": "lava",
			"pos": Vector3.ZERO,
			"radius": 4.0,
			"life": 0.0,
			"max_life": 8.0,
			"tick_accum": 0.0
		})

func _park_all_dynamic_pools() -> void:
	for p in _prop_pool:
		var rb: RigidBody3D = p["rb"]
		rb.freeze = true
		rb.visible = false
		rb.collision_layer = 0
		rb.collision_mask = 0
		rb.linear_velocity = Vector3.ZERO
		rb.angular_velocity = Vector3.ZERO
		rb.global_position = PARK_POS

	for d in _debris_pool:
		d["active"] = false
		var rb: RigidBody3D = d["rb"]
		rb.freeze = true
		rb.visible = false
		rb.collision_layer = 0
		rb.collision_mask = 0
		rb.linear_velocity = Vector3.ZERO
		rb.angular_velocity = Vector3.ZERO
		rb.global_position = PARK_POS
	_active_debris = 0

	for z in _ground_zones:
		z["active"] = false
		(z["root"] as Node3D).visible = false
		(z["root"] as Node3D).global_position = PARK_POS

func _build_starfield_and_embers() -> void:
	_citadel_sky_root = Node3D.new()
	_citadel_sky_root.name = "CitadelSky"
	add_child(_citadel_sky_root)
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
	_citadel_sky_root.add_child(stars)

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
	_citadel_sky_root.add_child(gp)

func _build_horizon_shards() -> void:
	_citadel_shards_root = Node3D.new()
	_citadel_shards_root.name = "CitadelShards"
	add_child(_citadel_shards_root)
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
		_citadel_shards_root.add_child(m)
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

# ---------- Destructible Jolt Citadel Architecture Assembly ----------

func regenerate_wfc(seed_val := 0) -> int:
	for ch in _arch_root.get_children():
		ch.queue_free()
	_park_all_dynamic_pools()
	obstacles.clear()
	nav_circles.clear()
	nav_boxes.clear()
	occluder_aabbs.clear()
	destructibles.clear()
	_body_to_item.clear()
	_crystals.clear()
	_braziers.clear()

	cracked_count = 0
	devastated_count = 0
	destroyed_count = 0
	molten_count = 0
	frozen_count = 0
	lightning_struck_count = 0

	# 4 Stepped Obsidian Plinths & 11-deg Sloped IK Ramps (now 100% destructible & elemental!)
	_build_destructible_dais_ramps()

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
					_add_walkway(wx, wz - 5.35, 5.3, 5.3)
					_add_walkway(wx, wz + 5.35, 5.3, 5.3)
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
					# Split 16m wall into two 8m destructible Jolt sections for tactical wall breaching!
					_add_wall(wx, wz - TILE_SIZE * 0.25, TILE_SIZE * 0.5, true)
					_add_wall(wx, wz + TILE_SIZE * 0.25, TILE_SIZE * 0.5, true)
				"wall_ew":
					_add_wall(wx - TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5, false)
					_add_wall(wx + TILE_SIZE * 0.25, wz, TILE_SIZE * 0.5, false)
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

	rebuild_active_topology()
	spawn_jolt_arena_props(MAX_JOLT_PROPS)
	_topology_dirty = true
	return wfc_seed

func _register_destructible(item: Dictionary) -> Dictionary:
	item["hp"] = float(item["max_hp"])
	item["stage"] = 0        # 0=intact, 1=cracked, 2=devastated, 3=destroyed
	item["destroyed"] = false
	item["crack"] = 0.0
	item["lava"] = 0.0
	item["freeze"] = 0.0
	item["shock"] = 0.0
	item["molten_counted"] = false
	item["frozen_counted"] = false
	item["shock_counted"] = false
	destructibles.append(item)
	var body: CollisionObject3D = item.get("body", null)
	if body != null:
		_body_to_item[body.get_instance_id()] = item
	return item

func _build_destructible_dais_ramps() -> void:
	for i in range(4):
		var a := float(i) * (PI * 0.5) + PI * 0.25
		var p_pos := Vector3(cos(a) * 15.8, 0.35, sin(a) * 15.8)
		var plat := StaticBody3D.new()
		plat.collision_layer = 1
		plat.collision_mask = 0
		plat.position = p_pos
		plat.rotation.y = -a
		_arch_root.add_child(plat)
		var pm := MeshInstance3D.new()
		var pbm := BoxMesh.new()
		pbm.size = Vector3(5.2, 0.70, 5.4)
		pm.mesh = pbm
		pm.material_override = _dest_stone_mat
		plat.add_child(pm)
		var pc := CollisionShape3D.new()
		var pbs := BoxShape3D.new()
		pbs.size = pbm.size
		pc.shape = pbs
		plat.add_child(pc)
		_register_destructible({
			"kind": "plinth",
			"is_metal": false,
			"body": plat,
			"pos": p_pos,
			"radius": 3.0,
			"height": 0.7,
			"max_hp": 135.0,
			"meshes": [pm],
			"cap_meshes": [],
			"stump": null
		})

		var r_pos := Vector3(cos(a) * 11.6, 0.22, sin(a) * 11.6)
		var ramp := StaticBody3D.new()
		ramp.collision_layer = 1
		ramp.collision_mask = 0
		ramp.position = r_pos
		ramp.rotation = Vector3(0.0, -a, 0.19)
		_arch_root.add_child(ramp)
		var rm := MeshInstance3D.new()
		var rbm := BoxMesh.new()
		rbm.size = Vector3(3.8, 0.44, 4.8)
		rm.mesh = rbm
		rm.material_override = _dest_stone_mat
		ramp.add_child(rm)
		var rc := CollisionShape3D.new()
		var rbs := BoxShape3D.new()
		rbs.size = rbm.size
		rc.shape = rbs
		ramp.add_child(rc)
		_register_destructible({
			"kind": "ramp",
			"is_metal": false,
			"body": ramp,
			"pos": r_pos,
			"radius": 2.6,
			"height": 0.5,
			"max_hp": 100.0,
			"meshes": [rm],
			"cap_meshes": [],
			"stump": null
		})

func _add_walkway(x: float, z: float, w: float, d: float) -> void:
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = Vector3(x, -0.02, z)
	_arch_root.add_child(body)

	var m := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(w, 0.10, d)
	m.mesh = bm
	m.material_override = _dest_walkway_mat
	body.add_child(m)

	var col := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(w, 0.10, d)
	col.shape = bs
	body.add_child(col)

	_register_destructible({
		"kind": "walkway",
		"is_metal": false,
		"body": body,
		"pos": Vector3(x, 0.05, z),
		"radius": maxf(w, d) * 0.45,
		"height": 0.2,
		"max_hp": 90.0,
		"meshes": [m],
		"cap_meshes": [],
		"stump": null
	})

func _add_pillar(x: float, z: float, h: float, is_doom: bool) -> Dictionary:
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
	base.material_override = _dest_steel_mat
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
	shaft.material_override = _dest_stone_mat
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

	# Broken jagged foundation stump left behind after total collapse!
	var stump := MeshInstance3D.new()
	var stm := CylinderMesh.new()
	stm.top_radius = 0.95
	stm.bottom_radius = 1.48
	stm.height = 1.15
	stm.radial_segments = 6
	stump.mesh = stm
	stump.material_override = _dest_stone_mat
	stump.position = Vector3(x, 0.58, z)
	stump.visible = false
	_arch_root.add_child(stump)

	var occ_info := _attach_box_occluder(body, Vector3(0.0, (h + 0.85) * 0.5, 0.0), Vector3(1.26, h + 0.85, 1.26), Vector3(x, 0.0, z))
	return _register_destructible({
		"kind": "pillar",
		"is_metal": false,
		"body": body,
		"pos": Vector3(x, 0.0, z),
		"radius": 1.9,
		"height": h + 1.2,
		"max_hp": 125.0,
		"meshes": [base, shaft, stump],
		"cap_meshes": [crys, band],
		"stump": stump,
		"has_obs": true,
		"obs": Vector3(x, z, 1.9),
		"has_nav_circle": true,
		"nav_circle": Vector3(x, z, 1.65),
		"occ_node": occ_info["node"],
		"occ_aabb": occ_info["aabb"]
	})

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
	ped.material_override = _dest_steel_mat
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

	var br_entry := {"flame": flame, "disc": disc, "phase": randf() * 10.0, "frozen": false}
	_braziers.append(br_entry)
	_register_destructible({
		"kind": "brazier",
		"is_metal": true,
		"body": body,
		"pos": Vector3(x, 0.0, z),
		"radius": 1.25,
		"height": 2.2,
		"max_hp": 72.0,
		"meshes": [ped],
		"cap_meshes": [flame],
		"brazier_ref": br_entry,
		"stump": null,
		"has_obs": true,
		"obs": Vector3(x, z, 1.15),
		"has_nav_circle": true,
		"nav_circle": Vector3(x, z, 1.05)
	})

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
	cone.material_override = _dest_steel_mat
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

	var stump := MeshInstance3D.new()
	var stm := CylinderMesh.new()
	stm.top_radius = 1.8
	stm.bottom_radius = 2.9
	stm.height = 1.5
	stm.radial_segments = 5
	stump.mesh = stm
	stump.material_override = _dest_steel_mat
	stump.position = Vector3(x, 0.75, z)
	stump.visible = false
	_arch_root.add_child(stump)

	var occ_info := _attach_box_occluder(body, Vector3(0.0, h * 0.26, 0.0), Vector3(2.1, h * 0.52, 2.1), Vector3(x, 0.0, z))
	_register_destructible({
		"kind": "spire",
		"is_metal": true,
		"body": body,
		"pos": Vector3(x, 0.0, z),
		"radius": 2.9,
		"height": h,
		"max_hp": 165.0,
		"meshes": [cone, stump],
		"cap_meshes": [crys],
		"stump": stump,
		"has_obs": true,
		"obs": Vector3(x, z, 2.8),
		"has_nav_circle": true,
		"nav_circle": Vector3(x, z, 2.55),
		"occ_node": occ_info["node"],
		"occ_aabb": occ_info["aabb"]
	})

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
	wall.material_override = _dest_stone_mat
	wall.position.y = h * 0.5
	body.add_child(wall)

	var cap := MeshInstance3D.new()
	var cm := BoxMesh.new()
	cm.size = Vector3(w + 0.45, 0.42, d + 0.45)
	cap.mesh = cm
	cap.material_override = _dest_steel_mat
	cap.position.y = h + 0.2
	cap.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cap.visibility_range_end = 88.0
	cap.visibility_range_end_margin = 6.0
	body.add_child(cap)

	var stump := MeshInstance3D.new()
	var sbm := BoxMesh.new()
	sbm.size = Vector3(w * 0.92, 0.55, d * 0.92)
	stump.mesh = sbm
	stump.material_override = _dest_stone_mat
	stump.position = Vector3(x, 0.26, z)
	stump.visible = false
	_arch_root.add_child(stump)

	var ow := maxf(0.4, w - 0.16)
	var oh := maxf(0.4, h - 0.08)
	var od := maxf(0.4, d - 0.16)
	var occ_info := _attach_box_occluder(body, Vector3(0.0, oh * 0.5, 0.0), Vector3(ow, oh, od), Vector3(x, 0.0, z))
	_register_destructible({
		"kind": "wall",
		"is_metal": false,
		"body": body,
		"pos": Vector3(x, 0.0, z),
		"box_size": Vector3(w, h, d),
		"radius": maxf(w, d) * 0.52,
		"height": h,
		"max_hp": 105.0,
		"meshes": [wall, cap, stump],
		"cap_meshes": [cap],
		"stump": stump,
		"has_obs": true,
		"obs": Vector3(x, z, maxf(w, d) * 0.42),
		"has_nav_box": true,
		"nav_box": Vector4(x - w * 0.5, z - d * 0.5, x + w * 0.5, z + d * 0.5),
		"occ_node": occ_info["node"],
		"occ_aabb": occ_info["aabb"]
	})

func _add_arch(x: float, z: float, is_ns: bool, is_doom: bool) -> void:
	var span := 10.5
	var h := 9.2
	var p1 := _add_pillar(x - (span * 0.5 if is_ns else 0.0), z - (0.0 if is_ns else span * 0.5), h, is_doom)
	var p2 := _add_pillar(x + (span * 0.5 if is_ns else 0.0), z + (0.0 if is_ns else span * 0.5), h, is_doom)

	var lw := span + 2.4 if is_ns else 2.6
	var ld := 2.6 if is_ns else span + 2.4
	var l_pos := Vector3(x, h + 0.9, z)

	var lbody := StaticBody3D.new()
	lbody.collision_layer = 1
	lbody.collision_mask = 0
	lbody.position = l_pos
	_arch_root.add_child(lbody)

	var lcol := CollisionShape3D.new()
	var lbs := BoxShape3D.new()
	lbs.size = Vector3(lw, 1.5, ld)
	lcol.shape = lbs
	lbody.add_child(lcol)

	var lintel := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(lw, 1.5, ld)
	lintel.mesh = bm
	lintel.material_override = _dest_steel_mat
	lbody.add_child(lintel)

	var occ_info := _attach_box_occluder(lbody, Vector3.ZERO, Vector3(lw - 0.16, 1.34, ld - 0.16), l_pos)
	_register_destructible({
		"kind": "lintel",
		"is_metal": true,
		"body": lbody,
		"pos": l_pos,
		"box_size": Vector3(lw, 1.5, ld),
		"radius": maxf(lw, ld) * 0.5,
		"height": 1.5,
		"max_hp": 95.0,
		"meshes": [lintel],
		"cap_meshes": [],
		"stump": null,
		"supports": [p1, p2],
		"occ_node": occ_info["node"],
		"occ_aabb": occ_info["aabb"]
	})

func _attach_box_occluder(parent: Node3D, local_center: Vector3, box_size: Vector3, parent_world_offset: Vector3) -> Dictionary:
	var occ_inst := OccluderInstance3D.new()
	var box_occ := BoxOccluder3D.new()
	box_occ.size = box_size
	occ_inst.occluder = box_occ
	occ_inst.position = local_center
	parent.add_child(occ_inst)
	var world_center := parent_world_offset + local_center
	var aabb := AABB(world_center - box_size * 0.5, box_size)
	return {"node": occ_inst, "aabb": aabb}

func spawn_jolt_arena_props(count := MAX_JOLT_PROPS) -> void:
	var total := mini(count, _prop_pool.size())
	var rng := RandomNumberGenerator.new()
	rng.seed = wfc_seed + 5150

	for i in range(total):
		var slot: Dictionary = _prop_pool[i]
		var rb: RigidBody3D = slot["rb"]
		var bs: BoxShape3D = slot["shape"]
		var mi: MeshInstance3D = slot["mesh"]
		var band: MeshInstance3D = slot["band"]
		var pmat: PhysicsMaterial = slot["pmat"]

		var px := 0.0
		var pz := 0.0
		var placed := false
		for _try in range(18):
			var a := (float(i) / float(total)) * TAU + rng.randf_range(-0.18, 0.18)
			var r := 14.0 + float(i % 4) * 16.5 + rng.randf_range(-2.5, 2.5)
			var tx := cos(a) * r
			var tz := sin(a) * r
			if not (_obs_grid != null and _obs_grid.has_obstacle_near(tx, tz, 2.4)):
				px = tx; pz = tz; placed = true
				break
		if not placed:
			continue

		var sx := 1.15 + float(i % 3) * 0.30
		var sy := 1.25 + float((i + 1) % 3) * 0.42
		var sz := sx
		var sz_v := Vector3(sx, sy, sz)
		slot["size"] = sz_v
		bs.size = sz_v
		mi.scale = sz_v
		band.scale = Vector3(sx, 1.0, sz)
		mi.set_instance_shader_parameter("crack_level", 0.0)
		mi.set_instance_shader_parameter("lava_level", 0.0)
		mi.set_instance_shader_parameter("freeze_level", 0.0)
		mi.set_instance_shader_parameter("shock_level", 0.0)

		pmat.friction = 0.65
		pmat.bounce = 0.22
		rb.mass = 20.0 * sx * sy
		rb.global_position = Vector3(px, sy * 0.5 + 0.15, pz)
		rb.rotation = Vector3(0.0, rng.randf() * TAU, 0.0)
		rb.linear_velocity = Vector3.ZERO
		rb.angular_velocity = Vector3.ZERO
		rb.collision_layer = 9  # Layer 1 (World/Projectile hits) | Layer 8 (Jolt dynamic rubble collisions)
		rb.collision_mask = 11  # Collides with World(1), Fighters(2), and Jolt Props/Debris(8)
		rb.visible = true
		rb.freeze = false

		_register_destructible({
			"kind": "jolt_crate",
			"is_metal": (i % 3 == 0),
			"is_dynamic": true,
			"body": rb,
			"pmat": pmat,
			"pos": rb.global_position,
			"box_size": sz_v,
			"radius": maxf(sx, sz) * 0.72,
			"height": sy,
			"max_hp": 65.0,
			"meshes": [mi],
			"cap_meshes": [band],
			"stump": null
		})

func rebuild_active_topology() -> void:
	obstacles.clear()
	nav_circles.clear()
	nav_boxes.clear()
	occluder_aabbs.clear()

	for item in destructibles:
		if bool(item["destroyed"]):
			continue
		if bool(item.get("has_obs", false)):
			obstacles.append(item["obs"])
		if bool(item.get("has_nav_circle", false)):
			nav_circles.append(item["nav_circle"])
		if bool(item.get("has_nav_box", false)):
			nav_boxes.append(item["nav_box"])
		if item.has("occ_aabb"):
			occluder_aabbs.append(item["occ_aabb"])

	if _obs_grid != null:
		_obs_grid.bake_obstacles(obstacles)

# ---------- Jolt Elemental Damage, Fracture Rubble & Landscape Hazards ----------

func apply_attack_impact(collider: Object, hit_pos: Vector3, hit_dir: Vector3, dmg: float, splash: float, raw_elem: String, is_heavy: bool, vfx = null, sfx = null, fighters = null) -> void:
	var elem := classify_arena_element(raw_elem)
	var direct_item: Dictionary = {}
	if collider != null:
		var cid := collider.get_instance_id()
		if _body_to_item.has(cid):
			direct_item = _body_to_item[cid]
			_damage_arena_item(direct_item, dmg * (1.35 if is_heavy else 0.95), elem, hit_pos, hit_dir, vfx, sfx, fighters)
		elif (cid == _ground_body_id or hit_pos.y <= 1.25) and (is_heavy or splash >= 2.5 or dmg >= 28.0):
			# Direct heavy strike on the Citadel / Terrain3D floor carves an elemental crater hazard & chips Jolt rubble!
			spawn_ground_hazard(hit_pos, elem, clampf(maxf(3.2, splash * 0.65), 3.0, 6.8))
			_spawn_jolt_debris_burst(hit_pos + Vector3(0, 0.25, 0), -hit_dir + Vector3(0, 1.2, 0), 4, Vector3(0.45, 0.32, 0.45), false, 1.0 if elem == "lava" else 0.0, 1.0 if elem == "ice" else 0.0, 1.0 if elem == "lightning" else 0.0)

	var blast_r := maxf(splash, 2.4 if is_heavy else 0.0)
	if blast_r > 0.5:
		apply_radial_devastation(hit_pos, blast_r, dmg * 0.78, raw_elem, vfx, sfx, fighters, direct_item)
	elif collider != null and collider is RigidBody3D:
		var rb := collider as RigidBody3D
		rb.apply_impulse(hit_dir.normalized() * clampf(dmg * 11.0, 80.0, 680.0) + Vector3(0, 45.0, 0))

func apply_radial_devastation(center: Vector3, radius: float, base_dmg: float, raw_elem: String, vfx = null, sfx = null, fighters = null, skip_item: Dictionary = {}) -> void:
	var elem := classify_arena_element(raw_elem)
	var r_sq := (radius + 2.8) * (radius + 2.8)

	if center.y <= 3.2 and radius >= 3.2:
		spawn_ground_hazard(Vector3(center.x, 0.04, center.z), elem, clampf(radius * 0.62, 3.0, 7.2))

	for item in destructibles:
		if bool(item["destroyed"]) or item == skip_item:
			continue
		var ipos: Vector3 = (item["body"] as Node3D).global_position if bool(item.get("is_dynamic", false)) else item["pos"]
		var item_center := ipos + Vector3(0.0, float(item["height"]) * 0.45, 0.0)
		var d_sq := center.distance_squared_to(item_center)
		var eff_r := radius + float(item["radius"])
		if d_sq <= minf(r_sq + float(item["radius"]) * 8.0, eff_r * eff_r):
			var d := sqrt(d_sq)
			var falloff := clampf(1.0 - (d / maxf(1.0, eff_r)) * 0.55, 0.28, 1.0)
			var out_dir := (item_center - center).normalized() if d > 0.1 else Vector3.UP
			_damage_arena_item(item, base_dmg * falloff, elem, item_center, out_dir, vfx, sfx, fighters)

	apply_jolt_explosion_impulse(center, radius * 1.35, clampf(base_dmg * 12.0, 140.0, 820.0))

func apply_jolt_explosion_impulse(center: Vector3, radius: float, strength: float) -> void:
	var r2 := radius * radius
	for p in _prop_pool:
		var rb: RigidBody3D = p["rb"]
		if rb.freeze or not rb.visible:
			continue
		var d2 := center.distance_squared_to(rb.global_position)
		if d2 <= r2:
			var dist := maxf(0.4, sqrt(d2))
			var dir := (rb.global_position - center) / dist
			var fall := clampf(1.0 - dist / radius, 0.2, 1.0)
			rb.apply_impulse((dir + Vector3(0, 0.45, 0)).normalized() * strength * fall)

	if _active_debris > 0:
		for d in _debris_pool:
			if not bool(d["active"]):
				continue
			var rb: RigidBody3D = d["rb"]
			var d2 := center.distance_squared_to(rb.global_position)
			if d2 <= r2:
				var dist := maxf(0.3, sqrt(d2))
				var dir := (rb.global_position - center) / dist
				var fall := clampf(1.0 - dist / radius, 0.2, 1.0)
				rb.apply_impulse((dir + Vector3(0, 0.55, 0)).normalized() * (strength * 0.42 * fall))

func _damage_arena_item(item: Dictionary, dmg: float, elem: String, hit_pos: Vector3, hit_dir: Vector3, vfx, sfx, fighters) -> void:
	if bool(item["destroyed"]):
		return

	var body: CollisionObject3D = item["body"]
	var ipos: Vector3 = body.global_position if bool(item.get("is_dynamic", false)) else item["pos"]
	var struct_dmg := dmg

	# 1. Elemental Transformation & Cross-Element Physics!
	if elem == "lava":
		if float(item["freeze"]) > 0.2:
			# Flash-thaw frozen structure in a burst of steam!
			item["freeze"] = maxf(0.0, float(item["freeze"]) - 0.65)
			if vfx != null: vfx.play_effekseer("wind_dash", hit_pos, Vector3.UP, 0.65, Color(0.75, 0.92, 1.0))
		item["lava"] = clampf(float(item["lava"]) + clampf(dmg / 42.0, 0.28, 0.85), 0.0, 1.0)
		if float(item["lava"]) >= 0.35 and not bool(item["molten_counted"]):
			item["molten_counted"] = true
			molten_count += 1
		if item.has("brazier_ref"):
			(item["brazier_ref"]["flame"] as MeshInstance3D).material_override = _flame_lava
			item["brazier_ref"]["frozen"] = false
		if bool(item.get("is_dynamic", false)):
			var pm: PhysicsMaterial = item["pmat"]
			pm.friction = 0.88
			pm.bounce = 0.08
		if vfx != null and randf() < 0.65:
			vfx.play_effekseer("fire_proj", hit_pos, Vector3.UP, 0.52, Color(1.0, 0.38, 0.04))

	elif elem == "ice":
		item["lava"] = maxf(0.0, float(item["lava"]) - 0.55)
		item["freeze"] = clampf(float(item["freeze"]) + clampf(dmg / 36.0, 0.34, 0.92), 0.0, 1.0)
		if float(item["freeze"]) >= 0.35 and not bool(item["frozen_counted"]):
			item["frozen_counted"] = true
			frozen_count += 1
		if item.has("brazier_ref"):
			(item["brazier_ref"]["flame"] as MeshInstance3D).material_override = _flame_ice
			item["brazier_ref"]["frozen"] = true
		if bool(item.get("is_dynamic", false)):
			# Frozen Jolt crates become frictionless ice blocks that slide across the Citadel!
			var pm_i: PhysicsMaterial = item["pmat"]
			pm_i.friction = 0.04
			pm_i.bounce = 0.42
		if vfx != null and randf() < 0.65:
			vfx.play_effekseer("ice_shard", hit_pos, Vector3.UP, 0.55, Color(0.36, 0.84, 1.0))

	elif elem == "lightning":
		# Brittle Shatter Bonus: Lightning hitting a Frozen structure deals 1.65x structural shatter damage!
		if float(item["freeze"]) >= 0.40:
			struct_dmg *= 1.65
			if vfx != null:
				vfx.play_effekseer("ice_ult", hit_pos, Vector3.UP, 0.68, Color(0.45, 0.90, 1.0))
		item["shock"] = clampf(float(item["shock"]) + clampf(dmg / 34.0, 0.42, 1.0), 0.0, 1.0)
		if float(item["shock"]) >= 0.35 and not bool(item["shock_counted"]):
			item["shock_counted"] = true
			lightning_struck_count += 1
		if vfx != null:
			var sky_strike := (String(item["kind"]) == "spire" or String(item["kind"]) == "pillar") and dmg >= 28.0
			vfx.play_effekseer("lightning_ult" if sky_strike else "lightning", hit_pos, Vector3.UP, 0.72 if sky_strike else 0.52, Color(0.75, 0.52, 1.0))
		# Conductive Metal Spires, Pillars, Lintels & Braziers arc chain-lightning to nearby fighters!
		if (bool(item.get("is_metal", false)) or String(item["kind"]) == "pillar") and fighters != null and vfx != null:
			for f in fighters:
				if f["alive"] and float(f["dim_timer"]) <= 0.0:
					var fp: Vector3 = f["pos"] + Vector3(0, 1.35, 0)
					var df := hit_pos.distance_to(fp)
					if df > 0.3 and df <= 7.2:
						vfx.beam(hit_pos, (fp - hit_pos).normalized(), df, Color(0.72, 0.55, 1.0), 0.34, 0.18)
						f["hp"] = maxf(1.0, float(f["hp"]) - 6.5)
						break

	# Dynamic Jolt RigidBody3D impulse on hit!
	if bool(item.get("is_dynamic", false)) and body is RigidBody3D:
		var rb := body as RigidBody3D
		rb.apply_impulse((hit_dir.normalized() + Vector3(0, 0.32, 0)) * clampf(struct_dmg * 9.5, 65.0, 520.0))

	# 2. Structural Integrity Progression: INTACT (0) -> CRACKED (1) -> DEVASTATED (2) -> DESTROYED (3)
	if float(item["freeze"]) >= 0.55 and elem != "ice":
		struct_dmg *= 1.45 # Frozen masonry is brittle!

	var prev_stage := int(item["stage"])
	var new_hp := maxf(0.0, float(item["hp"]) - struct_dmg)
	item["hp"] = new_hp
	var ratio := new_hp / maxf(1.0, float(item["max_hp"]))
	item["crack"] = clampf(1.0 - ratio, 0.0, 1.0)
	_sync_item_shader_uniforms(item)

	if new_hp <= 0.0:
		_destroy_arena_item(item, hit_pos, hit_dir, elem, vfx, sfx)
		return

	var new_stage := 2 if ratio < 0.36 else (1 if ratio < 0.72 else 0)
	if new_stage > prev_stage:
		item["stage"] = new_stage
		if new_stage == 1:
			cracked_count += 1
			_spawn_jolt_debris_burst(hit_pos, hit_dir, 2, Vector3(0.38, 0.34, 0.38), bool(item.get("is_metal", false)), float(item["lava"]), float(item["freeze"]), float(item["shock"]))
		elif new_stage == 2:
			devastated_count += 1
			# Devastated: shear off upper caps/crystals & tilt buckled geometry!
			for cm in item["cap_meshes"]:
				if is_instance_valid(cm):
					(cm as Node3D).visible = false
			if not bool(item.get("is_dynamic", false)) and String(item["kind"]) != "walkway":
				(body as Node3D).rotation.z = randf_range(-0.07, 0.07)
				(body as Node3D).rotation.x = randf_range(-0.06, 0.06)
			_spawn_jolt_debris_burst(hit_pos + Vector3(0, 0.4, 0), hit_dir, 3, Vector3(0.52, 0.46, 0.52), bool(item.get("is_metal", false)), float(item["lava"]), float(item["freeze"]), float(item["shock"]))

func _sync_item_shader_uniforms(item: Dictionary) -> void:
	var cr := float(item["crack"])
	var lv := float(item["lava"])
	var fr := float(item["freeze"])
	var sh := float(item["shock"])
	var meshes: Array = item["meshes"]
	for m in meshes:
		if is_instance_valid(m) and m is GeometryInstance3D:
			var gi := m as GeometryInstance3D
			gi.set_instance_shader_parameter("crack_level", cr)
			gi.set_instance_shader_parameter("lava_level", lv)
			gi.set_instance_shader_parameter("freeze_level", fr)
			gi.set_instance_shader_parameter("shock_level", sh)

func _destroy_arena_item(item: Dictionary, hit_pos: Vector3, hit_dir: Vector3, elem: String, vfx, sfx) -> void:
	if bool(item["destroyed"]):
		return
	item["destroyed"] = true
	item["stage"] = 3
	item["crack"] = 1.0
	destroyed_count += 1

	var body: CollisionObject3D = item["body"]
	var center: Vector3 = body.global_position if bool(item.get("is_dynamic", false)) else (item["pos"] as Vector3) + Vector3(0, float(item["height"]) * 0.45, 0)

	if bool(item.get("is_dynamic", false)):
		var rb := body as RigidBody3D
		rb.freeze = true
		rb.visible = false
		rb.collision_layer = 0
		rb.collision_mask = 0
		rb.global_position = PARK_POS
	else:
		body.collision_layer = 0
		body.collision_mask = 0
		(body as Node3D).visible = false
		if item.get("occ_node") != null and is_instance_valid(item["occ_node"]):
			(item["occ_node"] as Node3D).visible = false
		if item.get("stump") != null and is_instance_valid(item["stump"]):
			var st := item["stump"] as MeshInstance3D
			st.visible = true
			st.set_instance_shader_parameter("crack_level", 1.0)
			st.set_instance_shader_parameter("lava_level", float(item["lava"]))
			st.set_instance_shader_parameter("freeze_level", float(item["freeze"]))
			st.set_instance_shader_parameter("shock_level", float(item["shock"]))

	# Burst into real Jolt RigidBody3D fracture blocks carrying the structure's elemental state!
	var kind := String(item["kind"])
	var chunk_cnt := 8 if (kind == "wall" or kind == "spire") else (6 if (kind == "pillar" or kind == "lintel") else 4)
	var chunk_sz := Vector3(0.75, 0.58, 0.72) if (kind == "wall" or kind == "spire" or kind == "pillar") else Vector3(0.48, 0.36, 0.48)
	_spawn_jolt_debris_burst(center, hit_dir, chunk_cnt, chunk_sz, bool(item.get("is_metal", false)), float(item["lava"]), float(item["freeze"]), float(item["shock"]))

	# Leave elemental ground pool beneath collapsed molten/frozen/lightning structures!
	if center.y <= 6.5 and (float(item["lava"]) >= 0.3 or float(item["freeze"]) >= 0.3 or float(item["shock"]) >= 0.3):
		var z_elem := "lava" if float(item["lava"]) >= maxf(float(item["freeze"]), float(item["shock"])) else ("ice" if float(item["freeze"]) >= float(item["shock"]) else "lightning")
		spawn_ground_hazard(Vector3(center.x, 0.04, center.z), z_elem, clampf(float(item["radius"]) * 1.45, 2.8, 5.8))

	if vfx != null:
		if float(item["freeze"]) >= 0.35:
			vfx.play_effekseer("ice_ult", center, Vector3.UP, 0.78, Color(0.40, 0.86, 1.0))
			vfx.shockwave(Vector3(center.x, 0.15, center.z), Color(0.40, 0.86, 1.0), 5.5, 0.36)
		elif float(item["lava"]) >= 0.35:
			vfx.play_effekseer("fire_ult", center, Vector3.UP, 0.78, Color(1.0, 0.38, 0.04))
			vfx.shockwave(Vector3(center.x, 0.15, center.z), Color(1.0, 0.38, 0.04), 5.8, 0.40)
		elif float(item["shock"]) >= 0.35:
			vfx.play_effekseer("lightning_ult", center, Vector3.UP, 0.78, Color(0.75, 0.50, 1.0))
			vfx.shockwave(Vector3(center.x, 0.15, center.z), Color(0.75, 0.50, 1.0), 5.8, 0.36)
		else:
			vfx.play_effekseer("hit_heavy", center, Vector3.UP, 0.75, Color(0.85, 0.75, 0.55))
			vfx.burst(center, Color(0.75, 0.80, 0.90), true)
	if sfx != null:
		sfx.explosion()

	# Cascade Collapse: if a support pillar collapses, any overhead Arch Lintel resting on it crashes down too!
	if kind == "pillar":
		for other in destructibles:
			if not bool(other["destroyed"]) and String(other["kind"]) == "lintel" and other.has("supports"):
				var sups: Array = other["supports"]
				if sups.has(item):
					_destroy_arena_item(other, other["pos"], Vector3.DOWN, elem, vfx, null)

	if bool(item.get("has_obs", false)) or bool(item.get("has_nav_box", false)) or bool(item.get("has_nav_circle", false)) or item.has("occ_aabb"):
		rebuild_active_topology()
		_topology_dirty = true

func _spawn_jolt_debris_burst(origin: Vector3, dir: Vector3, count: int, base_size: Vector3, is_metal: bool, lava_v: float, freeze_v: float, shock_v: float) -> void:
	if _debris_pool.is_empty():
		return
	var base_d := dir.normalized() if dir.length_squared() > 0.01 else Vector3.UP
	var is_icy := freeze_v >= 0.35

	for k in range(count):
		var slot: Dictionary = _debris_pool[_debris_cursor]
		_debris_cursor = (_debris_cursor + 1) % MAX_JOLT_DEBRIS
		if not bool(slot["active"]):
			_active_debris += 1
		slot["active"] = true
		slot["life"] = 7.5 + randf() * 2.5
		slot["max_life"] = slot["life"]

		var rb: RigidBody3D = slot["rb"]
		var bs: BoxShape3D = slot["shape"]
		var mi: MeshInstance3D = slot["mesh"]
		var pm: PhysicsMaterial = slot["pmat"]

		var sc := Vector3(
			base_size.x * randf_range(0.68, 1.28),
			base_size.y * randf_range(0.65, 1.35),
			base_size.z * randf_range(0.68, 1.28)
		)
		if is_icy:
			mi.mesh = slot["shard_mesh"]
			sc.y *= 1.45
		else:
			mi.mesh = slot["block_mesh"] if (k % 2 == 0) else slot["shard_mesh"]

		slot["base_scale"] = sc
		bs.size = Vector3(maxf(0.22, sc.x), maxf(0.22, sc.y), maxf(0.22, sc.z))
		mi.scale = sc
		mi.material_override = _dest_steel_mat if is_metal else _dest_stone_mat
		mi.set_instance_shader_parameter("crack_level", 1.0)
		mi.set_instance_shader_parameter("lava_level", lava_v)
		mi.set_instance_shader_parameter("freeze_level", freeze_v)
		mi.set_instance_shader_parameter("shock_level", shock_v)

		pm.friction = 0.05 if is_icy else (0.88 if lava_v >= 0.35 else 0.58)
		pm.bounce = 0.44 if is_icy else (0.10 if lava_v >= 0.35 else 0.26)

		var spread := Vector3(randf_range(-1.0, 1.0), randf_range(0.35, 1.25), randf_range(-1.0, 1.0)).normalized()
		var launch_dir := (base_d * 0.55 + spread * 0.85).normalized()
		var spd := randf_range(8.5, 19.5) * (1.25 if is_icy else 1.0)

		rb.freeze = false
		rb.collision_layer = 8
		rb.collision_mask = 9 # Collides with Jolt floor/walls/props (1) and other Jolt debris (8)!
		rb.global_position = origin + Vector3(randf_range(-0.65, 0.65), randf_range(0.15, 0.95), randf_range(-0.65, 0.65))
		rb.rotation = Vector3(randf() * TAU, randf() * TAU, randf() * TAU)
		rb.linear_velocity = launch_dir * spd
		rb.angular_velocity = Vector3(randf_range(-11.0, 11.0), randf_range(-11.0, 11.0), randf_range(-11.0, 11.0))
		rb.visible = true

func spawn_ground_hazard(pos: Vector3, elem: String, radius: float) -> void:
	if _ground_zones.is_empty():
		return
	# Merge/refresh if an identical hazard already sits right here
	for existing in _ground_zones:
		if bool(existing["active"]) and String(existing["element"]) == elem and (existing["pos"] as Vector3).distance_squared_to(pos) < 6.25:
			existing["life"] = existing["max_life"]
			existing["radius"] = maxf(float(existing["radius"]), radius)
			(existing["root"] as Node3D).scale = Vector3(float(existing["radius"]), 1.0, float(existing["radius"]))
			return

	var z: Dictionary = _ground_zones[_zone_cursor]
	_zone_cursor = (_zone_cursor + 1) % MAX_GROUND_ZONES
	z["active"] = true
	z["element"] = elem
	z["pos"] = Vector3(pos.x, 0.04, pos.z)
	z["radius"] = radius
	z["max_life"] = 8.5 if elem != "lightning" else 6.5
	z["life"] = z["max_life"]
	z["tick_accum"] = 0.0

	var root: Node3D = z["root"]
	var disc: MeshInstance3D = z["disc"]
	var rim: MeshInstance3D = z["rim"]
	root.global_position = z["pos"]
	root.scale = Vector3(radius, 1.0, radius)
	root.visible = true

	match elem:
		"lava":
			disc.material_override = _lava_zone_mat
			rim.set_instance_shader_parameter("crack_level", 1.0)
			rim.set_instance_shader_parameter("lava_level", 1.0)
			rim.set_instance_shader_parameter("freeze_level", 0.0)
			rim.set_instance_shader_parameter("shock_level", 0.0)
		"ice":
			disc.material_override = _ice_zone_mat
			rim.set_instance_shader_parameter("crack_level", 0.7)
			rim.set_instance_shader_parameter("lava_level", 0.0)
			rim.set_instance_shader_parameter("freeze_level", 1.0)
			rim.set_instance_shader_parameter("shock_level", 0.0)
		_:
			disc.material_override = _shock_zone_mat
			rim.set_instance_shader_parameter("crack_level", 0.9)
			rim.set_instance_shader_parameter("lava_level", 0.0)
			rim.set_instance_shader_parameter("freeze_level", 0.0)
			rim.set_instance_shader_parameter("shock_level", 1.0)

func get_ground_hazard_at(pos: Vector3) -> String:
	if pos.y > 1.35:
		return ""
	for z in _ground_zones:
		if not bool(z["active"]):
			continue
		var zp: Vector3 = z["pos"]
		var r: float = z["radius"]
		var dx := pos.x - zp.x
		var dz := pos.z - zp.z
		if (dx * dx + dz * dz) <= (r * r):
			return String(z["element"])
	return ""

# ---------- Pooled Loot Pickups ----------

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
	var pois := get_poi_markers()
	for i in range(limit):
		var t: Array = types[i % types.size()]
		var pos := Vector3.ZERO
		if active_map == "island_of_time" and not pois.is_empty():
			var pm: Dictionary = pois[i % pois.size()]
			var mp: Vector3 = pm["pos"]
			var ang := randf() * TAU
			var rad := randf_range(5.0, minf(16.0, float(pm["radius"]) * 0.55))
			var cx := mp.x + cos(ang) * rad
			var cz := mp.z + sin(ang) * rad
			pos = Vector3(cx, get_ground_height(cx, cz) + 1.3, cz)
		else:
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

# ---------- Storm, Debris Decay & Ambient Animation ----------

func reset_storm(mode: String) -> void:
	var mr := get_map_radius()
	storm["phase"] = 1
	storm["state"] = "waiting"
	storm["center"] = Vector2.ZERO
	storm["radius"] = mr + 12.0 if mode == "practice" else (minf(58.0, mr * 0.65) if mode == "duel" else mr - 8.0)
	storm["timer"] = 18.0 if mode == "duel" else 22.0
	storm["damage_per_sec"] = 0.0 if mode == "practice" else (5.0 if mode == "duel" else 3.5)
	var show_storm := (mode != "practice")
	if _storm_wall != null: _storm_wall.visible = show_storm
	if _storm_edge != null: _storm_edge.visible = show_storm
	if _next_ring != null: _next_ring.visible = show_storm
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

	# Fade & recycle expired Jolt fracture debris chunks cleanly back into pool
	if _active_debris > 0:
		for d in _debris_pool:
			if not bool(d["active"]):
				continue
			d["life"] = float(d["life"]) - dt
			var rem: float = d["life"]
			var rb: RigidBody3D = d["rb"]
			if rem <= 0.0 or rb.global_position.y < -12.0:
				d["active"] = false
				_active_debris = maxi(0, _active_debris - 1)
				rb.freeze = true
				rb.visible = false
				rb.collision_layer = 0
				rb.collision_mask = 0
				rb.linear_velocity = Vector3.ZERO
				rb.angular_velocity = Vector3.ZERO
				rb.global_position = PARK_POS
			elif rem < 1.2:
				var s_f := clampf(rem / 1.2, 0.05, 1.0)
				(d["mesh"] as Node3D).scale = (d["base_scale"] as Vector3) * s_f

	# Tick Ground Elemental Hazard Zones (Molten Lava Pools, Frozen Ice Sheets, Lightning Fissures)
	for z in _ground_zones:
		if not bool(z["active"]):
			continue
		z["life"] = float(z["life"]) - dt
		var zrem: float = z["life"]
		var zroot: Node3D = z["root"]
		if zrem <= 0.0:
			z["active"] = false
			zroot.visible = false
			zroot.global_position = PARK_POS
		elif zrem < 1.4:
			var zs := float(z["radius"]) * clampf(zrem / 1.4, 0.1, 1.0)
			zroot.scale = Vector3(zs, 1.0, zs)

	# Decay shock flicker slightly over time while keeping permanent scorched cracks
	for item in destructibles:
		if not bool(item["destroyed"]) and float(item["shock"]) > 0.25:
			item["shock"] = maxf(0.25, float(item["shock"]) - dt * 0.18)
			for m in item["meshes"]:
				if is_instance_valid(m) and m is GeometryInstance3D:
					(m as GeometryInstance3D).set_instance_shader_parameter("shock_level", float(item["shock"]))

	var prop_lod_dist_sq := 68.0 * 68.0
	if active_map == "island_of_time" and island != null:
		island.call("tick", dt)
	else:
		for c in _crystals:
			var n: Node3D = c["node"]
			if not is_instance_valid(n) or not n.is_visible_in_tree():
				continue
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
			if not is_instance_valid(f) or not f.is_visible_in_tree():
				continue
			if bool(b.get("frozen", false)):
				# Frozen brazier flame stands crystallized motionless!
				f.scale = Vector3(1.05, 1.15, 1.05)
				continue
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
			ln.position.y = lp.y + sin(_elapsed * 2.6 + float(l["phase"])) * 0.24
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
