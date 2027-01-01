class_name CitadelTerrain
extends Node3D

# Runtime + Editor-compatible Terrain3D v1.1.0 setup controller.
# Uses ClassDB dynamic instantiation/calls (matching VFXManager's Effekseer pattern)
# so GDScript parses cleanly even if opened before GDExtension reload.

const ARENA_FLAT_RADIUS := 114.0
const RIM_OUTER_RADIUS := 122.0
const MAP_SIZE := 512
const HALF_WORLD := 256.0
const DATA_DIR := "res://terrain_data"

# Verified Terrain3D v1.1.0 enum constants
const T3D_REGION_SIZE_512 := 512
const T3D_WORLD_BG_NONE := 0
const T3D_COLLISION_FULL_GAME := 3

var terrain_ready := false
var terrain_node: Node3D = null

func setup(pbr: PBRLibrary, existing_terrain: Node3D = null) -> bool:
	if not ClassDB.class_exists("Terrain3D"):
		push_warning("CitadelTerrain: Terrain3D GDExtension is not loaded; falling back to flat arena floor.")
		return false

	if existing_terrain != null and is_instance_valid(existing_terrain):
		terrain_node = existing_terrain
	else:
		terrain_node = ClassDB.instantiate("Terrain3D") as Node3D
		if terrain_node == null:
			push_warning("CitadelTerrain: Failed to instantiate Terrain3D node.")
			return false
		terrain_node.name = "Terrain3D"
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
		mat_obj.call("set_shader_param", "auto_slope", 6.0)
		mat_obj.call("set_shader_param", "blend_sharpness", 0.92)

	_setup_assets(pbr)
	_ensure_initial_heightmap()

	terrain_ready = true
	return true

func set_active(enabled: bool) -> void:
	if terrain_node != null and is_instance_valid(terrain_node):
		terrain_node.visible = enabled
		var col_obj: Object = terrain_node.get("collision")
		if col_obj != null:
			col_obj.set("mode", T3D_COLLISION_FULL_GAME if enabled else 0)

func _setup_assets(pbr: PBRLibrary) -> void:
	var assets_obj: Object = terrain_node.get("assets")
	if assets_obj == null:
		return
	var existing_count := int(assets_obj.call("get_texture_count"))
	if existing_count > 0:
		return

	var stone_pair := pbr.build_terrain3d_packed_pair("citadel_stone")
	var cliff_pair := pbr.build_terrain3d_packed_pair("volcanic_cliff")

	var stone_ta := _make_texture_asset(
		"Citadel Obsidian Stone",
		stone_pair["albedo_height"],
		stone_pair["normal_roughness"],
		0.22,
		0.08,
		0.15
	)
	var cliff_ta := _make_texture_asset(
		"Volcanic Basalt Cliff",
		cliff_pair["albedo_height"],
		cliff_pair["normal_roughness"],
		0.14,
		0.18,
		0.25
	)

	if stone_ta != null:
		assets_obj.call("set_texture_asset", 0, stone_ta)
	if cliff_ta != null:
		assets_obj.call("set_texture_asset", 1, cliff_ta)

func _make_texture_asset(
	asset_name: String,
	alb_ht: Texture2D,
	nrm_rgh: Texture2D,
	uv_scale: float,
	detile_rot: float,
	detile_shift: float
) -> Resource:
	if not ClassDB.class_exists("Terrain3DTextureAsset"):
		return null
	var ta := ClassDB.instantiate("Terrain3DTextureAsset") as Resource
	if ta == null:
		return null
	ta.set("name", asset_name)
	ta.set("albedo_texture", alb_ht)
	ta.set("normal_texture", nrm_rgh)
	ta.set("uv_scale", uv_scale)
	ta.set("detiling_rotation", detile_rot)
	ta.set("detiling_shift", detile_shift)
	return ta

func _ensure_initial_heightmap() -> void:
	var data_obj: Object = terrain_node.get("data")
	if data_obj == null:
		return
	var region_count := int(data_obj.call("get_region_count"))
	if region_count > 0:
		return

	var noise := FastNoiseLite.new()
	noise.seed = 202701
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = 0.014
	noise.fractal_type = FastNoiseLite.FRACTAL_RIDGED
	noise.fractal_octaves = 4

	var detail_noise := FastNoiseLite.new()
	detail_noise.seed = 77113
	detail_noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	detail_noise.frequency = 0.048
	detail_noise.fractal_octaves = 2

	var h_img := Image.create_empty(MAP_SIZE, MAP_SIZE, false, Image.FORMAT_RF)
	for iz in range(MAP_SIZE):
		var wz := float(iz) - HALF_WORLD
		for ix in range(MAP_SIZE):
			var wx := float(ix) - HALF_WORLD
			var r := sqrt(wx * wx + wz * wz)
			var h := 0.0
			if r <= ARENA_FLAT_RADIUS:
				h = 0.0
			elif r <= RIM_OUTER_RADIUS:
				var t := (r - ARENA_FLAT_RADIUS) / (RIM_OUTER_RADIUS - ARENA_FLAT_RADIUS)
				var s := t * t * (3.0 - 2.0 * t)
				h = s * 2.5
			else:
				var outer_t := clampf((r - RIM_OUTER_RADIUS) / 68.0, 0.0, 1.0)
				var edge_fade := 1.0 - clampf((r - 220.0) / 34.0, 0.0, 1.0)
				var ridge := clampf(noise.get_noise_2d(wx, wz) * 0.5 + 0.5, 0.0, 1.0)
				var crag := detail_noise.get_noise_2d(wx, wz) * 4.2
				var peak := lerpf(16.0, 54.0, ridge * ridge) + crag
				var ramp := outer_t * outer_t * (3.0 - 2.0 * outer_t)
				h = lerpf(2.5, maxf(18.0, peak), ramp) * edge_fade
			h_img.set_pixel(ix, iz, Color(h, 0.0, 0.0, 1.0))

	data_obj.call("import_images", [h_img, null, null], Vector3(-HALF_WORLD, 0.0, -HALF_WORLD), 0.0, 1.0)
