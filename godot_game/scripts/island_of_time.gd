class_name IslandOfTime
extends Node3D

# Map 2: ISLAND OF TIME — Adventure-scale Prince of Persia: Warrior Within Terrain3D island
# ruled by Empress Reign (Empress's Hourglass Throne, Clockwork Tower, Garden/Water Tower,
# Sacrificial Courtyard, Fortress Gate, Shipwreck Beach, and stormy surrounding ocean).

const ISLAND_RADIUS := 185.0
const MAP_SIZE := 512
const HALF_WORLD := 256.0
const OCEAN_Y := -0.35
const DATA_DIR := "res://terrain_data_island"

const T3D_REGION_SIZE_512 := 512
const T3D_WORLD_BG_NONE := 0
const T3D_COLLISION_FULL_GAME := 3

const OCEAN_SHADER := preload("res://shaders/island_ocean.gdshader")

var terrain_ready := false
var terrain_node: Node3D = null
var poi_markers: Array[Dictionary] = []

var _pbr: PBRLibrary
var _sandstone_mat: StandardMaterial3D
var _bronze_mat: StandardMaterial3D
var _dark_wood_mat: StandardMaterial3D
var _sand_gold_glow: StandardMaterial3D
var _empress_glow: StandardMaterial3D
var _oasis_mat: StandardMaterial3D
var _waterfall_mat: StandardMaterial3D

var _ocean_mesh: MeshInstance3D
var _fallback_body: StaticBody3D
var _landmarks_root: Node3D
var _gears: Array[Dictionary] = []
var _portal_rings: Array[Node3D] = []
var _hourglass_sand: Array[Node3D] = []
var _brazier_flames: Array[Dictionary] = []
var _elapsed := 0.0
var _last_zone := ""

static func _smoothstep(edge0: float, edge1: float, x: float) -> float:
	var t := clampf((x - edge0) / maxf(0.0001, edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

static func _dist_to_segment(p: Vector2, a: Vector2, b: Vector2) -> float:
	var ab := b - a
	var l2 := ab.length_squared()
	if l2 < 0.0001:
		return p.distance_to(a)
	var t := clampf((p - a).dot(ab) / l2, 0.0, 1.0)
	return p.distance_to(a + ab * t)

static func _blend_plateau(base_h: float, p: Vector2, center: Vector2, flat_r: float, fall_r: float, target_h: float) -> float:
	var d := p.distance_to(center)
	var w := 1.0 - _smoothstep(flat_r, fall_r, d)
	return lerpf(base_h, target_h, w)

static func _blend_road(base_h: float, p: Vector2, a: Vector2, b: Vector2, half_w: float, fall_w: float, ha: float, hb: float) -> float:
	var ab := b - a
	var l2 := ab.length_squared()
	var t := clampf((p - a).dot(ab) / maxf(0.0001, l2), 0.0, 1.0)
	var d := p.distance_to(a + ab * t)
	var w := 1.0 - _smoothstep(half_w, fall_w, d)
	var rh := lerpf(ha, hb, t)
	return lerpf(base_h, rh, w)

# Exact analytical height function shared by Terrain3D, landmarks, spawns, loot, and fallback mesh.
static func sample_height(wx: float, wz: float) -> float:
	var p := Vector2(wx, wz)
	var r := p.length()

	# Coastal silhouette with subtle organic coves
	var ang := atan2(wz, wx)
	var coast_r := 172.0 + sin(ang * 3.0 + 0.5) * 9.0 + cos(ang * 5.0 - 0.8) * 6.0
	if r > coast_r + 36.0:
		return -5.0

	# Base island elevation dome rising softly from stormy seabed
	var sea_blend := 1.0 - _smoothstep(coast_r - 22.0, coast_r + 28.0, r)
	var h := lerpf(-5.0, 7.5, sea_blend)

	# Outer jagged northern/side gothic sea-cliffs framing Empress's Fortress (kept open on South beach!)
	var north_mask := _smoothstep(55.0, -45.0, wz)
	var cliff_band := _smoothstep(108.0, 138.0, r) * (1.0 - _smoothstep(156.0, 182.0, r))
	var crag := (sin(wx * 0.09 + wz * 0.05) * 0.5 + 0.5) * 16.0 + (cos(wx * 0.17 - wz * 0.13) * 0.5 + 0.5) * 10.0
	h += cliff_band * north_mask * (24.0 + crag)

	# Gentle coastal rocky hills between wings so terrain feels wild and dramatic
	var hill_n := sin(wx * 0.042 + 1.1) * cos(wz * 0.038 - 0.4) * 3.8 + sin(wx * 0.085 - wz * 0.07) * 1.8
	h += hill_n * _smoothstep(24.0, 72.0, r) * (1.0 - _smoothstep(140.0, 175.0, r))

	# Zone 6: Northern Summit — Empress Reign's Hourglass Throne Citadel (y = 28m)
	h = _blend_plateau(h, p, Vector2(0.0, -88.0), 30.0, 56.0, 28.0)

	# Zone 4: Western Wing — Clockwork Tower Plateau (y = 18m)
	h = _blend_plateau(h, p, Vector2(-95.0, 5.0), 26.0, 48.0, 18.0)

	# Zone 5: Eastern Wing — Garden / Water Tower Terrace (y = 18m)
	h = _blend_plateau(h, p, Vector2(95.0, 5.0), 26.0, 48.0, 18.0)

	# Zone 3: Sacrificial Courtyard & Sand Portal Plaza (y = 12m)
	h = _blend_plateau(h, p, Vector2(0.0, 42.0), 30.0, 52.0, 12.0)

	# Zone 1: South Shore — Shipwreck Beach landing (y = 1.6m → 4.5m gentle slope)
	h = _blend_plateau(h, p, Vector2(0.0, 146.0), 28.0, 54.0, 2.2)

	# Wide walkable roads connecting EVERY landmark smoothly (all slopes comfortably < 22 degrees!)
	# Beach -> Grand Fortress Gate -> Courtyard
	h = _blend_road(h, p, Vector2(0.0, 144.0), Vector2(0.0, 102.0), 11.0, 22.0, 2.2, 7.6)
	h = _blend_road(h, p, Vector2(0.0, 102.0), Vector2(0.0, 52.0), 10.5, 22.0, 7.6, 12.0)

	# Courtyard -> Western Clockwork Tower ridge
	h = _blend_road(h, p, Vector2(-24.0, 36.0), Vector2(-74.0, 12.0), 9.0, 19.0, 12.0, 18.0)
	# Courtyard -> Eastern Garden / Water Tower ridge
	h = _blend_road(h, p, Vector2(24.0, 36.0), Vector2(74.0, 12.0), 9.0, 19.0, 12.0, 18.0)

	# Grand Summit Avenue: Courtyard -> Empress Reign's Hourglass Throne
	h = _blend_road(h, p, Vector2(0.0, 18.0), Vector2(0.0, -56.0), 10.5, 22.0, 12.0, 28.0)

	# Upper scenic side paths directly linking Clockwork/Garden wings to the Summit
	h = _blend_road(h, p, Vector2(-78.0, -14.0), Vector2(-26.0, -76.0), 6.5, 16.0, 18.0, 28.0)
	h = _blend_road(h, p, Vector2(78.0, -14.0), Vector2(26.0, -76.0), 6.5, 16.0, 18.0, 28.0)

	# Smooth final outer ocean drop so coastline transitions cleanly beneath water
	if r > coast_r - 12.0:
		var drop := _smoothstep(coast_r - 12.0, coast_r + 22.0, r)
		# Keep the South Beach shallow longer
		if wz > 105.0 and absf(wx) < 42.0:
			drop *= 0.65
		h = lerpf(h, -4.8, drop)

	return h

func setup(pbr: PBRLibrary, existing_terrain: Node3D = null) -> void:
	_pbr = pbr
	_sandstone_mat = pbr.build_island_sandstone_pbr_material()
	_bronze_mat = pbr.build_clockwork_bronze_pbr_material()

	_dark_wood_mat = StandardMaterial3D.new()
	_dark_wood_mat.albedo_color = Color(0.18, 0.12, 0.08)
	_dark_wood_mat.roughness = 0.92
	_dark_wood_mat.metallic = 0.05

	_sand_gold_glow = _make_glow(Color(1.0, 0.78, 0.24), 2.5)
	_empress_glow = _make_glow(Color(0.80, 0.44, 1.0), 2.6)

	_oasis_mat = StandardMaterial3D.new()
	_oasis_mat.albedo_color = Color(0.08, 0.72, 0.78, 0.82)
	_oasis_mat.emission_enabled = true
	_oasis_mat.emission = Color(0.06, 0.56, 0.65)
	_oasis_mat.emission_energy_multiplier = 0.85
	_oasis_mat.roughness = 0.08
	_oasis_mat.metallic = 0.18
	_oasis_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	_waterfall_mat = StandardMaterial3D.new()
	_waterfall_mat.albedo_color = Color(0.45, 0.88, 0.98, 0.68)
	_waterfall_mat.emission_enabled = true
	_waterfall_mat.emission = Color(0.28, 0.72, 0.90)
	_waterfall_mat.emission_energy_multiplier = 1.15
	_waterfall_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_waterfall_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_waterfall_mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	poi_markers = [
		{"name": "SHIPWRECK BEACH", "pos": Vector3(0.0, sample_height(0.0, 146.0), 146.0), "color": Color(0.95, 0.82, 0.50), "radius": 30.0},
		{"name": "FORTRESS GATE", "pos": Vector3(0.0, sample_height(0.0, 102.0), 102.0), "color": Color(1.0, 0.68, 0.25), "radius": 20.0},
		{"name": "SACRIFICIAL COURTYARD", "pos": Vector3(0.0, sample_height(0.0, 42.0), 42.0), "color": Color(1.0, 0.78, 0.24), "radius": 32.0},
		{"name": "CLOCKWORK TOWER", "pos": Vector3(-95.0, sample_height(-95.0, 5.0), 5.0), "color": Color(0.92, 0.62, 0.20), "radius": 30.0},
		{"name": "GARDEN WATER TOWER", "pos": Vector3(95.0, sample_height(95.0, 5.0), 5.0), "color": Color(0.24, 0.92, 0.86), "radius": 30.0},
		{"name": "HOURGLASS THRONE", "pos": Vector3(0.0, sample_height(0.0, -88.0), -88.0), "color": Color(0.82, 0.44, 1.0), "radius": 34.0},
	]

	_setup_ocean()
	_setup_terrain3d(pbr, existing_terrain)
	if not terrain_ready:
		_build_fallback_terrain_mesh()

	_landmarks_root = Node3D.new()
	_landmarks_root.name = "IslandLandmarks"
	add_child(_landmarks_root)
	_build_shipwreck_beach()
	_build_fortress_gate()
	_build_courtyard()
	_build_clockwork_tower()
	_build_garden_tower()
	_build_hourglass_throne()

func _make_glow(col: Color, energy: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.emission_enabled = true
	m.emission = col
	m.emission_energy_multiplier = energy
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return m

func _setup_ocean() -> void:
	_ocean_mesh = MeshInstance3D.new()
	_ocean_mesh.name = "StormyOcean"
	var pm := PlaneMesh.new()
	pm.size = Vector2(960.0, 960.0)
	pm.subdivide_width = 96
	pm.subdivide_depth = 96
	_ocean_mesh.mesh = pm
	var smat := ShaderMaterial.new()
	smat.shader = OCEAN_SHADER
	_ocean_mesh.material_override = smat
	_ocean_mesh.position.y = OCEAN_Y
	add_child(_ocean_mesh)

func _setup_terrain3d(pbr: PBRLibrary, existing_terrain: Node3D) -> void:
	if not ClassDB.class_exists("Terrain3D"):
		push_warning("IslandOfTime: Terrain3D GDExtension not loaded; using fallback island mesh.")
		return
	if existing_terrain != null and is_instance_valid(existing_terrain):
		terrain_node = existing_terrain
	else:
		terrain_node = ClassDB.instantiate("Terrain3D") as Node3D
		if terrain_node == null:
			return
		terrain_node.name = "IslandTerrain3D"
		add_child(terrain_node)

	terrain_node.set("data_directory", DATA_DIR)
	terrain_node.set("region_size", T3D_REGION_SIZE_512)
	terrain_node.set("vertex_spacing", 1.0)
	terrain_node.set("free_editor_textures", false)

	var col_obj: Object = terrain_node.get("collision")
	if col_obj != null:
		col_obj.set("mode", T3D_COLLISION_FULL_GAME)
		col_obj.set("layer", 1)
		col_obj.set("mask", 1)

	var mat_obj: Object = terrain_node.get("material")
	if mat_obj != null:
		mat_obj.set("world_background", T3D_WORLD_BG_NONE)
		mat_obj.set("auto_shader_enabled", true)
		mat_obj.call("set_shader_param", "auto_slope", 4.5)
		mat_obj.call("set_shader_param", "blend_sharpness", 0.88)

	var assets_obj: Object = terrain_node.get("assets")
	if assets_obj != null and int(assets_obj.call("get_texture_count")) == 0:
		var sand_pair := pbr.build_terrain3d_packed_pair("island_sandstone")
		var cliff_pair := pbr.build_terrain3d_packed_pair("island_cliff")
		var ta0 := _make_ta("Persian Sandstone & Sand", sand_pair["albedo_height"], sand_pair["normal_roughness"], 0.18, 0.12, 0.18)
		var ta1 := _make_ta("Dark Coastal Sea-Cliff", cliff_pair["albedo_height"], cliff_pair["normal_roughness"], 0.14, 0.20, 0.24)
		if ta0 != null: assets_obj.call("set_texture_asset", 0, ta0)
		if ta1 != null: assets_obj.call("set_texture_asset", 1, ta1)

	var data_obj: Object = terrain_node.get("data")
	if data_obj != null and int(data_obj.call("get_region_count")) == 0:
		var h_img := Image.create_empty(MAP_SIZE, MAP_SIZE, false, Image.FORMAT_RF)
		for iz in range(MAP_SIZE):
			var wz := float(iz) - HALF_WORLD
			for ix in range(MAP_SIZE):
				var wx := float(ix) - HALF_WORLD
				h_img.set_pixel(ix, iz, Color(sample_height(wx, wz), 0.0, 0.0, 1.0))
		data_obj.call("import_images", [h_img, null, null], Vector3(-HALF_WORLD, 0.0, -HALF_WORLD), 0.0, 1.0)

	terrain_ready = true

func _make_ta(asset_name: String, alb_ht: Texture2D, nrm_rgh: Texture2D, uv_scale: float, d_rot: float, d_shift: float) -> Resource:
	if not ClassDB.class_exists("Terrain3DTextureAsset"):
		return null
	var ta := ClassDB.instantiate("Terrain3DTextureAsset") as Resource
	if ta == null:
		return null
	ta.set("name", asset_name)
	ta.set("albedo_texture", alb_ht)
	ta.set("normal_texture", nrm_rgh)
	ta.set("uv_scale", uv_scale)
	ta.set("detiling_rotation", d_rot)
	ta.set("detiling_shift", d_shift)
	return ta

func _build_fallback_terrain_mesh() -> void:
	var res := 96
	var step := 512.0 / float(res)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for iz in range(res):
		var z0 := -HALF_WORLD + float(iz) * step
		var z1 := z0 + step
		for ix in range(res):
			var x0 := -HALF_WORLD + float(ix) * step
			var x1 := x0 + step
			var p00 := Vector3(x0, sample_height(x0, z0), z0)
			var p10 := Vector3(x1, sample_height(x1, z0), z0)
			var p01 := Vector3(x0, sample_height(x0, z1), z1)
			var p11 := Vector3(x1, sample_height(x1, z1), z1)
			st.add_vertex(p00); st.add_vertex(p10); st.add_vertex(p01)
			st.add_vertex(p10); st.add_vertex(p11); st.add_vertex(p01)
	st.generate_normals()
	var mesh := st.commit()
	_fallback_body = StaticBody3D.new()
	_fallback_body.collision_layer = 1
	_fallback_body.collision_mask = 0
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = _sandstone_mat
	_fallback_body.add_child(mi)
	var col := CollisionShape3D.new()
	var shape := mesh.create_trimesh_shape()
	col.shape = shape
	_fallback_body.add_child(col)
	add_child(_fallback_body)

# ---------- Landmark Builders ----------

func _add_solid_box(parent: Node3D, pos: Vector3, size: Vector3, mat: Material, rot := Vector3.ZERO) -> MeshInstance3D:
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = pos
	body.rotation = rot
	parent.add_child(body)

	var col := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	col.shape = bs
	body.add_child(col)

	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	body.add_child(mi)
	return mi

func _add_column(parent: Node3D, x: float, z: float, h: float, rad: float, glow_mat: Material = null) -> void:
	var gy := sample_height(x, z)
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	body.position = Vector3(x, gy, z)
	parent.add_child(body)

	var col := CollisionShape3D.new()
	var cs := CylinderShape3D.new()
	cs.radius = rad * 1.05
	cs.height = h
	col.shape = cs
	col.position.y = h * 0.5
	body.add_child(col)

	var shaft := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = rad * 0.86
	cm.bottom_radius = rad * 1.08
	cm.height = h
	cm.radial_segments = 10
	shaft.mesh = cm
	shaft.material_override = _sandstone_mat
	shaft.position.y = h * 0.5
	body.add_child(shaft)

	var cap := MeshInstance3D.new()
	var capm := BoxMesh.new()
	capm.size = Vector3(rad * 2.5, 0.75, rad * 2.5)
	cap.mesh = capm
	cap.material_override = _bronze_mat
	cap.position.y = h + 0.25
	body.add_child(cap)

	if glow_mat != null:
		var flame := MeshInstance3D.new()
		var fm := CylinderMesh.new()
		fm.top_radius = 0.08
		fm.bottom_radius = 0.52
		fm.height = 1.5
		fm.radial_segments = 6
		flame.mesh = fm
		flame.material_override = glow_mat
		flame.position.y = h + 1.35
		body.add_child(flame)
		_brazier_flames.append({"node": flame, "phase": (x + z) * 0.13})

func _add_gear(parent: Node3D, pos: Vector3, radius: float, rot: Vector3, speed: float) -> void:
	var g := Node3D.new()
	g.position = pos
	g.rotation = rot
	parent.add_child(g)

	var rim := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = radius * 0.74
	tm.outer_radius = radius
	tm.rings = 28
	tm.ring_segments = 8
	rim.mesh = tm
	rim.material_override = _bronze_mat
	g.add_child(rim)

	var spoke_m := BoxMesh.new()
	spoke_m.size = Vector3(radius * 1.8, radius * 0.12, radius * 0.14)
	for i in range(4):
		var sp := MeshInstance3D.new()
		sp.mesh = spoke_m
		sp.material_override = _bronze_mat
		sp.rotation.y = float(i) * (PI * 0.25)
		g.add_child(sp)

	var tooth_m := BoxMesh.new()
	tooth_m.size = Vector3(radius * 0.16, radius * 0.18, radius * 0.22)
	for i in range(12):
		var a := float(i) * TAU / 12.0
		var t := MeshInstance3D.new()
		t.mesh = tooth_m
		t.material_override = _bronze_mat
		t.position = Vector3(cos(a) * (radius * 1.06), 0.0, sin(a) * (radius * 1.06))
		t.rotation.y = -a
		g.add_child(t)

	_gears.append({"node": g, "speed": speed})

func _build_shipwreck_beach() -> void:
	var root := Node3D.new()
	root.name = "ShipwreckBeach"
	_landmarks_root.add_child(root)

	# Half-buried shipwrecked hull timbers & ribs on the western sand shore
	var sx := -18.0
	var sz := 148.0
	var sy := sample_height(sx, sz)
	_add_solid_box(root, Vector3(sx, sy + 0.8, sz), Vector3(11.5, 2.2, 4.2), _dark_wood_mat, Vector3(0.08, 0.35, -0.18))
	for i in range(4):
		var rx := sx - 3.8 + float(i) * 2.5
		_add_solid_box(root, Vector3(rx, sy + 2.6, sz - 0.8), Vector3(0.55, 3.8, 0.6), _dark_wood_mat, Vector3(0.28, 0.35, 0.12))
	# Broken ship mast jutting from the sand
	_add_solid_box(root, Vector3(sx + 2.0, sy + 5.2, sz + 0.6), Vector3(0.65, 11.5, 0.65), _dark_wood_mat, Vector3(0.18, 0.2, 0.34))

	# Welcome beach braziers guiding the player straight north toward the Fortress Gate
	_add_column(root, -12.0, 134.0, 4.2, 0.7, _sand_gold_glow)
	_add_column(root, 12.0, 134.0, 4.2, 0.7, _sand_gold_glow)

func _build_fortress_gate() -> void:
	var root := Node3D.new()
	root.name = "FortressGate"
	_landmarks_root.add_child(root)
	var gy := sample_height(0.0, 102.0)

	# Twin towering Persian Gate Bastions flanking the ascending road
	_add_solid_box(root, Vector3(-13.5, gy + 11.0, 102.0), Vector3(7.5, 24.0, 9.0), _sandstone_mat)
	_add_solid_box(root, Vector3(13.5, gy + 11.0, 102.0), Vector3(7.5, 24.0, 9.0), _sandstone_mat)
	# Overhead gate lintel arch
	_add_solid_box(root, Vector3(0.0, gy + 16.5, 102.0), Vector3(22.0, 3.8, 6.2), _sandstone_mat)
	_add_solid_box(root, Vector3(0.0, gy + 19.0, 102.0), Vector3(24.0, 1.2, 7.2), _bronze_mat)
	_add_column(root, -13.5, 108.0, 6.5, 0.9, _sand_gold_glow)
	_add_column(root, 13.5, 108.0, 6.5, 0.9, _sand_gold_glow)

func _build_courtyard() -> void:
	var root := Node3D.new()
	root.name = "SacrificialCourtyard"
	_landmarks_root.add_child(root)
	var cy := sample_height(0.0, 42.0)

	# Circular colonnade of weathered sandstone pillars around the central Sand Time Portal
	for i in range(8):
		var a := float(i) * TAU / 8.0 + PI * 0.125
		var px := cos(a) * 23.0
		var pz := 42.0 + sin(a) * 23.0
		_add_column(root, px, pz, 9.5, 1.05, _sand_gold_glow if (i % 2 == 0) else null)

	# Central Sand Time Portal ring on raised dais
	_add_solid_box(root, Vector3(0.0, cy + 0.4, 42.0), Vector3(8.5, 0.9, 5.5), _sandstone_mat)
	var portal := MeshInstance3D.new()
	var ptm := TorusMesh.new()
	ptm.inner_radius = 3.2
	ptm.outer_radius = 3.85
	ptm.rings = 36
	ptm.ring_segments = 8
	portal.mesh = ptm
	portal.material_override = _sand_gold_glow
	portal.position = Vector3(0.0, cy + 4.8, 42.0)
	portal.rotation.x = PI * 0.5
	root.add_child(portal)
	_portal_rings.append(portal)

func _build_clockwork_tower() -> void:
	var root := Node3D.new()
	root.name = "ClockworkTower"
	_landmarks_root.add_child(root)
	var gy := sample_height(-95.0, 5.0)

	# Monumental bronze gear tower backdrop on the west rim (General's Arena ready!)
	_add_solid_box(root, Vector3(-118.0, gy + 15.0, 5.0), Vector3(12.0, 32.0, 18.0), _sandstone_mat)
	_add_gear(root, Vector3(-110.5, gy + 16.0, 5.0), 11.5, Vector3(0.0, 0.0, PI * 0.5), 0.35)
	_add_gear(root, Vector3(-109.5, gy + 8.0, -7.5), 6.8, Vector3(0.0, 0.0, PI * 0.5), -0.58)
	_add_gear(root, Vector3(-109.5, gy + 24.5, 16.5), 5.8, Vector3(0.0, 0.0, PI * 0.5), 0.65)
	_add_column(root, -78.0, 18.0, 8.0, 0.95, _sand_gold_glow)
	_add_column(root, -78.0, -8.0, 8.0, 0.95, _sand_gold_glow)

func _build_garden_tower() -> void:
	var root := Node3D.new()
	root.name = "GardenWaterTower"
	_landmarks_root.add_child(root)
	var gy := sample_height(95.0, 5.0)

	# Weathered sandstone aqueduct arches & elevated water basin
	_add_solid_box(root, Vector3(114.0, gy + 12.0, 5.0), Vector3(8.0, 26.0, 22.0), _sandstone_mat)
	_add_solid_box(root, Vector3(114.0, gy + 25.5, 5.0), Vector3(9.0, 1.5, 24.0), _bronze_mat)

	# Glowing turquoise oasis pool embedded in the terrace
	var pool := MeshInstance3D.new()
	var pm := CylinderMesh.new()
	pm.top_radius = 8.5
	pm.bottom_radius = 8.5
	pm.height = 0.25
	pm.radial_segments = 24
	pool.mesh = pm
	pool.material_override = _oasis_mat
	pool.position = Vector3(98.0, gy + 0.16, 5.0)
	root.add_child(pool)

	# Shimmering waterfall sheet pouring down from the aqueduct into the oasis pool
	var wf := MeshInstance3D.new()
	var wm := BoxMesh.new()
	wm.size = Vector3(0.35, 24.0, 6.2)
	wf.mesh = wm
	wf.material_override = _waterfall_mat
	wf.position = Vector3(109.6, gy + 12.0, 5.0)
	root.add_child(wf)

	_add_column(root, 79.0, 18.0, 8.0, 0.95, _empress_glow)
	_add_column(root, 79.0, -8.0, 8.0, 0.95, _empress_glow)

func _build_hourglass_throne() -> void:
	var root := Node3D.new()
	root.name = "HourglassThroneCitadel"
	_landmarks_root.add_child(root)
	var gy := sample_height(0.0, -88.0)

	# Raised obsidian-sandstone throne dais
	_add_solid_box(root, Vector3(0.0, gy + 0.7, -96.0), Vector3(18.0, 1.6, 12.0), _sandstone_mat)
	# Twin monumental bronze pillars flanking the Hourglass of Time
	_add_solid_box(root, Vector3(-11.0, gy + 16.0, -104.0), Vector3(4.5, 34.0, 4.5), _sandstone_mat)
	_add_solid_box(root, Vector3(11.0, gy + 16.0, -104.0), Vector3(4.5, 34.0, 4.5), _sandstone_mat)
	_add_solid_box(root, Vector3(0.0, gy + 32.0, -104.0), Vector3(28.0, 3.0, 5.5), _bronze_mat)

	# Giant Hourglass of Time centerpiece!
	var hg := Node3D.new()
	hg.position = Vector3(0.0, gy + 16.0, -104.0)
	root.add_child(hg)

	var top_cone := MeshInstance3D.new()
	var tcm := CylinderMesh.new()
	tcm.top_radius = 6.2
	tcm.bottom_radius = 0.55
	tcm.height = 11.5
	tcm.radial_segments = 20
	top_cone.mesh = tcm
	top_cone.material_override = _sand_gold_glow
	top_cone.position.y = 6.0
	hg.add_child(top_cone)

	var bot_cone := MeshInstance3D.new()
	var bcm := CylinderMesh.new()
	bcm.top_radius = 0.55
	bcm.bottom_radius = 6.2
	bcm.height = 11.5
	bcm.radial_segments = 20
	bot_cone.mesh = bcm
	bot_cone.material_override = _empress_glow
	bot_cone.position.y = -6.0
	hg.add_child(bot_cone)

	var ring := MeshInstance3D.new()
	var rt := TorusMesh.new()
	rt.inner_radius = 7.4
	rt.outer_radius = 8.2
	rt.rings = 36
	ring.mesh = rt
	ring.material_override = _bronze_mat
	ring.rotation.x = PI * 0.5
	hg.add_child(ring)

	_hourglass_sand.append(top_cone)
	_hourglass_sand.append(bot_cone)
	_portal_rings.append(ring)

	# Empress Reign violet-gold throne obelisks framing the boss arena
	for i in range(6):
		var a := float(i) * TAU / 6.0
		_add_column(root, cos(a) * 26.0, -88.0 + sin(a) * 26.0, 11.0, 1.15, _empress_glow)

func set_active(enabled: bool) -> void:
	visible = enabled
	if _ocean_mesh != null:
		_ocean_mesh.visible = enabled
	if terrain_node != null and is_instance_valid(terrain_node):
		terrain_node.visible = enabled
		var col_obj: Object = terrain_node.get("collision")
		if col_obj != null:
			col_obj.set("mode", T3D_COLLISION_FULL_GAME if enabled else 0)
	if _fallback_body != null and is_instance_valid(_fallback_body):
		_fallback_body.visible = enabled
		_fallback_body.collision_layer = 1 if enabled else 0
	if _landmarks_root != null:
		_set_collisions_recursive(_landmarks_root, 1 if enabled else 0)

func _set_collisions_recursive(node: Node, layer: int) -> void:
	if node is CollisionObject3D:
		(node as CollisionObject3D).collision_layer = layer
	for ch in node.get_children():
		_set_collisions_recursive(ch, layer)

func get_spawn_point(mode: String) -> Dictionary:
	if mode == "practice":
		var p := Vector3(0.0, sample_height(0.0, 146.0) + 0.6, 146.0)
		return {"pos": p, "yaw": 0.0}
	var c := Vector3(0.0, sample_height(0.0, 42.0) + 0.6, 42.0)
	return {"pos": c, "yaw": 0.0}

func check_zone_banner(pos: Vector3) -> String:
	var best_name := ""
	var best_d := 1e9
	var p2 := Vector2(pos.x, pos.z)
	for m in poi_markers:
		var mp: Vector3 = m["pos"]
		var d := p2.distance_to(Vector2(mp.x, mp.z))
		if d <= float(m["radius"]) and d < best_d:
			best_d = d
			best_name = String(m["name"])
	if best_name != "" and best_name != _last_zone:
		_last_zone = best_name
		return best_name
	return ""

func tick(dt: float) -> void:
	_elapsed += dt
	for g in _gears:
		var gn: Node3D = g["node"]
		if is_instance_valid(gn):
			gn.rotate_y(float(g["speed"]) * dt)
	for pr in _portal_rings:
		if is_instance_valid(pr):
			pr.rotate_y(dt * 0.45)
	for b in _brazier_flames:
		var fn: Node3D = b["node"]
		if is_instance_valid(fn):
			var s := 0.88 + sin(_elapsed * 9.0 + float(b["phase"])) * 0.20
			fn.scale = Vector3(s, 0.92 + sin(_elapsed * 12.0 + float(b["phase"])) * 0.24, s)
