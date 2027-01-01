class_name ShaderPrecompiler
extends Node

# Staged GPU Shader & Vulkan Pipeline State Object (PSO) Precompiler for Godot 4.8.
# Renders every custom .gdshader, PBR material, OmniLight/DirectionalLight shadow permutation,
# GPUParticles3D compute + draw pass, MultiMesh instanced variant, Skinned GLB champion
# (opaque + spectral/transparent), and Sculta 3D hybrid GLB inside the active Camera3D frustum
# behind a sleek loading progress overlay before interactive gameplay begins.

signal precompile_completed(total_compiled: int)

const FORCEFIELD_SHADER := preload("res://shaders/forcefield.gdshader")
const VOID_DOME_SHADER := preload("res://shaders/void_dome.gdshader")
const STORM_WALL_SHADER := preload("res://shaders/storm_wall.gdshader")
const DESTRUCTIBLE_ARENA_SHADER := preload("res://shaders/destructible_arena.gdshader")
const DOOM_CAPE_SHADER := preload("res://shaders/doom_cape.gdshader")
const DOOM_ARMOR_SHADER := preload("res://shaders/doom_armor.gdshader")
const VATBakerScript := preload("res://scripts/vat_baker.gd")

var _host: Node3D
var _cam: Camera3D
var _pbr: PBRLibrary
var _proj_mm: MultiMesh

var _stage_root: Node3D
var _overlay: CanvasLayer
var _backdrop: ColorRect
var _bar: ProgressBar
var _stage_label: Label
var _pct_label: Label

var _step := 0
var _frame_hold := 0
var _compiled_count := 0
var _fading_out := false
var _fade_t := 0.0

const TOTAL_STEPS := 6

func start(host: Node3D, cam: Camera3D, pbr: PBRLibrary, proj_mm: MultiMesh) -> void:
	_host = host
	_cam = cam
	_pbr = pbr
	_proj_mm = proj_mm

	_build_loading_overlay()
	_build_stage_root()
	_step = 0
	_frame_hold = 0
	_run_step(0)

func _process(dt: float) -> void:
	if _fading_out:
		_fade_t += dt
		var a := clampf(1.0 - (_fade_t / 0.18), 0.0, 1.0)
		if _backdrop != null:
			_backdrop.modulate.a = a
		if _fade_t >= 0.18:
			if _overlay != null:
				_overlay.queue_free()
				_overlay = null
			queue_free()
		return

	# Keep warmup stage locked directly inside the active camera frustum so nothing is culled!
	_sync_stage_to_camera()

	if _frame_hold > 0:
		_frame_hold -= 1
		return

	_step += 1
	if _step < TOTAL_STEPS:
		_run_step(_step)
	elif _step == TOTAL_STEPS:
		_finish_warmup()

func _sync_stage_to_camera() -> void:
	if _stage_root != null and _cam != null and is_instance_valid(_cam):
		_stage_root.global_transform = _cam.global_transform * Transform3D(Basis.IDENTITY, Vector3(0.0, 0.0, -4.2))

func _build_stage_root() -> void:
	_stage_root = Node3D.new()
	_stage_root.name = "ShaderWarmupStage"
	_host.add_child(_stage_root)
	_sync_stage_to_camera()

	# Dedicated OmniLight3D ensures Forward Mobile compiles +OmniLight fragment permutations too!
	var omni := OmniLight3D.new()
	omni.light_energy = 1.6
	omni.omni_range = 8.0
	omni.light_color = Color(0.75, 0.95, 1.0)
	omni.position = Vector3(0.0, 1.2, 1.4)
	_stage_root.add_child(omni)

func _clear_stage_meshes() -> void:
	if _stage_root == null:
		return
	for ch in _stage_root.get_children():
		if not (ch is OmniLight3D):
			ch.queue_free()

func _run_step(s: int) -> void:
	_clear_stage_meshes()
	match s:
		0:
			_set_progress(0.14, "Compiling custom Forcefield, Null-Void & Storm shaders...")
			_warm_custom_gdshaders()
			_frame_hold = 1
		1:
			_set_progress(0.32, "Compiling Citadel PBR, clearcoat metal & shadow pipelines...")
			_warm_citadel_and_loot_materials()
			_frame_hold = 1
		2:
			_set_progress(0.52, "Compiling GPU Particle compute & instanced MultiMesh shaders...")
			_warm_particles_and_multimeshes()
			_frame_hold = 2 # 2 frames ensures one-shot/looping GPU compute + draw pass both execute!
		3:
			_set_progress(0.74, "Compiling Skinned Champion PBR & Spectral/Phase shaders...")
			_warm_skinned_champions()
			_frame_hold = 1
		4:
			_set_progress(0.92, "Compiling Sculta 3D Hybrid Creature & Golem shaders...")
			_warm_roster_creatures()
			_frame_hold = 1
		5:
			_set_progress(1.0, "Finalizing Vulkan pipeline cache...")
			_restore_projectile_multimesh()
			_frame_hold = 1

func _add_quad_or_sphere(mat: Material, offset: Vector3, use_sphere := true, cast_shadows := true) -> void:
	var mi := MeshInstance3D.new()
	if use_sphere:
		var sm := SphereMesh.new()
		sm.radius = 0.24
		sm.height = 0.48
		sm.radial_segments = 12
		sm.rings = 8
		mi.mesh = sm
	else:
		var cm := CylinderMesh.new()
		cm.top_radius = 0.24
		cm.bottom_radius = 0.24
		cm.height = 0.48
		cm.radial_segments = 12
		mi.mesh = cm
	mi.material_override = mat
	mi.position = offset
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_stage_root.add_child(mi)
	_compiled_count += 1

# Step 0: Custom .gdshader files (Forcefield normal + overcharged, Void Dome, Storm Wall)
func _warm_custom_gdshaders() -> void:
	var ff_normal := ShaderMaterial.new()
	ff_normal.shader = FORCEFIELD_SHADER
	ff_normal.set_shader_parameter("base_color", Color(0.15, 0.96, 0.52))
	ff_normal.set_shader_parameter("rim_color", Color(1.0, 0.85, 0.40))
	ff_normal.set_shader_parameter("overcharge", 0.0)
	ff_normal.set_shader_parameter("opacity", 0.86)
	_add_quad_or_sphere(ff_normal, Vector3(-0.9, 0.4, 0.0), true, false)

	var ff_over := ShaderMaterial.new()
	ff_over.shader = FORCEFIELD_SHADER
	ff_over.set_shader_parameter("base_color", Color(0.78, 0.49, 1.0))
	ff_over.set_shader_parameter("rim_color", Color(1.0, 0.92, 0.55))
	ff_over.set_shader_parameter("overcharge", 1.0)
	ff_over.set_shader_parameter("opacity", 0.92)
	_add_quad_or_sphere(ff_over, Vector3(-0.3, 0.4, 0.0), true, false)

	var void_mat := ShaderMaterial.new()
	void_mat.shader = VOID_DOME_SHADER
	void_mat.set_shader_parameter("fade", 1.0)
	_add_quad_or_sphere(void_mat, Vector3(0.3, 0.4, 0.0), true, false)

	var storm_mat := ShaderMaterial.new()
	storm_mat.shader = STORM_WALL_SHADER
	_add_quad_or_sphere(storm_mat, Vector3(0.9, 0.4, 0.0), false, false)

	var dest_mat := _pbr.build_destructible_arena_material("pillar")
	_add_quad_or_sphere(dest_mat, Vector3(0.0, -0.35, 0.0), true, true)

	# Warm bespoke Doctor Doom AAA shaders (outer cape, inner lining, titanium, gold, rune)
	for lining_flag in [0.0, 1.0]:
		var dc := _pbr.build_doom_aaa_material("doomcapelining" if lining_flag > 0.5 else "wovenhoodgreen", false)
		_add_quad_or_sphere(dc, Vector3(-0.75 + lining_flag * 0.4, -0.35, 0.0), true, true)
	for mn in ["doomtitanium", "doomgoldtrim", "doomarcanerune"]:
		var da := _pbr.build_doom_aaa_material(mn, false)
		_add_quad_or_sphere(da, Vector3(0.35, -0.35, 0.0), true, true)

# Step 1: Every PBRLibrary & WFCArena StandardMaterial3D permutation
func _warm_citadel_and_loot_materials() -> void:
	var mats: Array[Material] = [
		_pbr.build_arena_stone_material(),
		_pbr.build_pillar_stone_material(),
		_pbr.build_forged_metal_material(),
		_pbr.build_walkway_pbr_material(),
		_pbr.build_volcano_pbr_material(),
		_pbr.build_molten_lava_pbr_material(),
		_pbr.build_meteor_pbr_material(),
		_pbr.build_black_rock_armor_pbr_material(),
		_pbr.build_island_sandstone_pbr_material(),
		_pbr.build_temple_stone_pbr_material(),
		_pbr.build_castle_stone_pbr_material(),
		_pbr.build_clockwork_bronze_pbr_material(),
		_pbr.build_tree_bark_pbr_material(),
		_pbr.build_jungle_foliage_pbr_material(),
		_pbr.build_timber_pbr_material(),
		_pbr.build_boulder_pbr_material(),
	]

	# Opaque unshaded emissive (aura rings, loot cores, crystals)
	var glow_opaque := StandardMaterial3D.new()
	glow_opaque.albedo_color = Color(0.15, 0.96, 0.52)
	glow_opaque.emission_enabled = true
	glow_opaque.emission = Color(0.15, 0.96, 0.52)
	glow_opaque.emission_energy_multiplier = 2.2
	glow_opaque.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mats.append(glow_opaque)

	# Alpha-blended unshaded emissive (brazier flames, clone rings)
	var glow_alpha := StandardMaterial3D.new()
	glow_alpha.albedo_color = Color(0.78, 0.49, 1.0, 0.85)
	glow_alpha.emission_enabled = true
	glow_alpha.emission = Color(0.78, 0.49, 1.0)
	glow_alpha.emission_energy_multiplier = 2.5
	glow_alpha.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	glow_alpha.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mats.append(glow_alpha)

	# Double-sided alpha disc (rune floor sigils)
	var disc_mat := StandardMaterial3D.new()
	disc_mat.albedo_color = Color(0.15, 0.96, 0.52, 0.24)
	disc_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	disc_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	disc_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mats.append(disc_mat)

	for i in range(mats.size()):
		var col := (i % 4) - 1.5
		var row := float(i / 4) * 0.55 - 0.25
		_add_quad_or_sphere(mats[i], Vector3(col * 0.55, row, 0.0), true, true)

# Step 2: GPUParticles3D compute shaders (POINT + BOX emission) & MultiMesh instanced shaders
func _warm_particles_and_multimeshes() -> void:
	# 1. Point-burst GPUParticles3D (matches VFXManager._bursts compute + additive billboard quad draw!)
	var quad := QuadMesh.new()
	quad.size = Vector2(0.18, 0.18)
	var pmat := StandardMaterial3D.new()
	pmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pmat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	pmat.vertex_color_use_as_albedo = true
	pmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	quad.material = pmat

	var gp_burst := GPUParticles3D.new()
	gp_burst.amount = 8
	gp_burst.lifetime = 0.25
	gp_burst.explosiveness = 0.9
	gp_burst.draw_pass_1 = quad
	var pm_point := ParticleProcessMaterial.new()
	pm_point.direction = Vector3(0, 1, 0)
	pm_point.spread = 180.0
	pm_point.initial_velocity_min = 1.0
	pm_point.initial_velocity_max = 3.0
	pm_point.gravity = Vector3(0, -9.8, 0)
	pm_point.scale_min = 0.4
	pm_point.scale_max = 1.2
	pm_point.color = Color(0.2, 1.0, 0.6, 0.8)
	gp_burst.process_material = pm_point
	gp_burst.position = Vector3(-0.7, 0.2, 0.0)
	gp_burst.emitting = true
	_stage_root.add_child(gp_burst)
	_compiled_count += 2

	# 2. Box-emitter GPUParticles3D (matches WFCArena rising embers compute variant!)
	var gp_box := GPUParticles3D.new()
	gp_box.amount = 8
	gp_box.lifetime = 0.3
	gp_box.draw_pass_1 = quad
	var pm_box := ParticleProcessMaterial.new()
	pm_box.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm_box.emission_box_extents = Vector3(0.4, 0.2, 0.4)
	pm_box.gravity = Vector3(0, 1.5, 0)
	gp_box.process_material = pm_box
	gp_box.position = Vector3(0.7, 0.2, 0.0)
	gp_box.emitting = true
	_stage_root.add_child(gp_box)
	_compiled_count += 2

	# 3. VFX shockwave TorusMesh (UNSHADED + TRANSPARENCY_ALPHA + BLEND_MODE_ADD)
	var ring_mi := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.22
	tm.outer_radius = 0.28
	ring_mi.mesh = tm
	var rmat := StandardMaterial3D.new()
	rmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	rmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	rmat.albedo_color = Color(0.3, 1.0, 0.7, 0.7)
	ring_mi.material_override = rmat
	ring_mi.position = Vector3(0.0, 0.2, 0.0)
	_stage_root.add_child(ring_mi)
	_compiled_count += 1

	# 4. Live projectile MultiMesh instance (compiles USE_INSTANCING + INSTANCE_COLOR + BLEND_MODE_ADD!)
	if _proj_mm != null and _proj_mm.instance_count > 0:
		var world_front := _stage_root.global_transform.origin + Vector3(0.0, -0.35, 0.0)
		_proj_mm.visible_instance_count = 1
		_proj_mm.set_instance_transform(0, Transform3D(Basis.from_scale(Vector3(0.25, 0.25, 0.25)), world_front))
		_proj_mm.set_instance_color(0, Color(0.2, 1.0, 0.6))
		_compiled_count += 1

func _restore_projectile_multimesh() -> void:
	if _proj_mm != null and _proj_mm.instance_count > 0:
		var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0.0, -200.0, 0.0))
		_proj_mm.set_instance_transform(0, hidden)
		_proj_mm.visible_instance_count = 0

# Step 3: Skinned Champion GLBs (both Opaque PBR AND Spectral/Transparent Clone PBR!)
func _warm_skinned_champions() -> void:
	var specs := [
		["res://assets/models/doctor_doom.glb", "doom", false, Vector3(-0.95, -0.55, 0.0)],
		["res://assets/models/doctor_doom.glb", "doom", true,  Vector3(-0.32, -0.55, 0.0)],
		["res://assets/models/sorceress.glb",   "empress", false, Vector3(0.32, -0.55, 0.0)],
		["res://assets/models/sorceress.glb",   "empress", true,  Vector3(0.95, -0.55, 0.0)],
	]
	for sp in specs:
		var path: String = sp[0]
		if not ResourceLoader.exists(path):
			continue
		var ps := load(path) as PackedScene
		if ps == null:
			continue
		var inst := ps.instantiate() as Node3D
		if inst == null:
			continue
		inst.scale = Vector3.ONE * 0.42
		inst.position = sp[3]
		_stage_root.add_child(inst)
		_pbr.apply_character_pbr(inst, String(sp[1]), bool(sp[2]))
		_compiled_count += _count_meshes(inst)

	# Also precompile the GPU Vertex Animation Texture (VAT) Run shaders (opaque + alpha/spectral)!
	for vat_spec in [["doom", "res://assets/models/doctor_doom.glb", false, -0.6], ["doom", "res://assets/models/doctor_doom.glb", true, 0.0], ["empress", "res://assets/models/sorceress.glb", false, 0.6]]:
		var baked := VATBakerScript.get_or_bake_run(String(vat_spec[0]), String(vat_spec[1]), _pbr, self)
		var vmi := VATBakerScript.create_vat_mesh_instance(baked, bool(vat_spec[2]), 0.1)
		if vmi != null:
			vmi.visible = true
			vmi.scale = Vector3.ONE * 0.35
			vmi.position = Vector3(float(vat_spec[3]), 0.25, -0.4)
			_stage_root.add_child(vmi)
			_compiled_count += vmi.mesh.get_surface_count()

# Step 4: Every other GLB character in CharacterRoster (6 Sculta 3D Hybrids + any custom GLBs)
func _warm_roster_creatures() -> void:
	var all_chars := CharacterRoster.get_all()
	var idx := 0
	for cfg in all_chars:
		var cid := String(cfg.get("id", ""))
		if cid == "doom" or cid == "empress":
			continue
		var path := String(cfg.get("model_path", ""))
		if path == "" or not ResourceLoader.exists(path):
			continue
		var ps := load(path) as PackedScene
		if ps == null:
			continue
		var inst := ps.instantiate() as Node3D
		if inst == null:
			continue
		inst.scale = Vector3.ONE * 0.28
		var col := float(idx % 4) - 1.5
		var row := float(idx / 4) * 0.75 - 0.45
		inst.position = Vector3(col * 0.62, row, 0.0)
		_stage_root.add_child(inst)
		if cid in ["iron_man", "void_serpent", "iron_gorgon", "astral_stalker", "magma_titan", "frost_mantis", "rune_chimera"]:
			_pbr.apply_character_pbr(inst, cid, false)
		_compiled_count += maxi(1, _count_meshes(inst))
		idx += 1

func _count_meshes(n: Node) -> int:
	var c := 1 if (n is MeshInstance3D) else 0
	for ch in n.get_children():
		c += _count_meshes(ch)
	return c

func _finish_warmup() -> void:
	_restore_projectile_multimesh()
	if _stage_root != null:
		_stage_root.queue_free()
		_stage_root = null
	_set_progress(1.0, "All %d shaders & GPU pipelines precompiled!" % _compiled_count)
	precompile_completed.emit(_compiled_count)
	_fading_out = true
	_fade_t = 0.0

# ---------- Sleek Dark Glassmorphism Loading Overlay ----------

func _build_loading_overlay() -> void:
	_overlay = CanvasLayer.new()
	_overlay.name = "ShaderPrecompileOverlay"
	_overlay.layer = 120
	_host.add_child(_overlay)

	_backdrop = ColorRect.new()
	_backdrop.color = Color(0.03, 0.05, 0.09, 0.97)
	_backdrop.set_anchors_preset(Control.PRESET_FULL_RECT)
	_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	_overlay.add_child(_backdrop)

	var center := CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	_backdrop.add_child(center)

	var card := PanelContainer.new()
	card.custom_minimum_size = Vector2(520.0, 190.0)
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.06, 0.09, 0.16, 0.96)
	sb.border_color = Color(0.15, 0.96, 0.52, 0.72)
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(14)
	sb.content_margin_left = 28.0
	sb.content_margin_right = 28.0
	sb.content_margin_top = 24.0
	sb.content_margin_bottom = 24.0
	card.add_theme_stylebox_override("panel", sb)
	center.add_child(card)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 12)
	card.add_child(vbox)

	var title := Label.new()
	title.text = "DOOM vs EMPRESS REIGN"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 22)
	title.add_theme_color_override("font_color", Color(0.93, 0.97, 1.0))
	vbox.add_child(title)

	var sub := Label.new()
	sub.text = "PRECOMPILING SHADERS & GPU PIPELINES"
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sub.add_theme_font_size_override("font_size", 12)
	sub.add_theme_color_override("font_color", Color(0.15, 0.96, 0.52))
	vbox.add_child(sub)

	_bar = ProgressBar.new()
	_bar.min_value = 0.0
	_bar.max_value = 100.0
	_bar.value = 5.0
	_bar.show_percentage = false
	_bar.custom_minimum_size = Vector2(460.0, 14.0)

	var bar_bg := StyleBoxFlat.new()
	bar_bg.bg_color = Color(0.11, 0.15, 0.24, 1.0)
	bar_bg.set_corner_radius_all(7)
	_bar.add_theme_stylebox_override("background", bar_bg)

	var bar_fill := StyleBoxFlat.new()
	bar_fill.bg_color = Color(0.15, 0.96, 0.52, 1.0)
	bar_fill.set_corner_radius_all(7)
	_bar.add_theme_stylebox_override("fill", bar_fill)
	vbox.add_child(_bar)

	var row := HBoxContainer.new()
	vbox.add_child(row)

	_stage_label = Label.new()
	_stage_label.text = "Initializing Vulkan shader warmup..."
	_stage_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_stage_label.add_theme_font_size_override("font_size", 12)
	_stage_label.add_theme_color_override("font_color", Color(0.72, 0.80, 0.92))
	row.add_child(_stage_label)

	_pct_label = Label.new()
	_pct_label.text = "5%"
	_pct_label.add_theme_font_size_override("font_size", 12)
	_pct_label.add_theme_color_override("font_color", Color(0.78, 0.49, 1.0))
	row.add_child(_pct_label)

func _set_progress(ratio: float, status_text: String) -> void:
	var pct := clampf(ratio * 100.0, 0.0, 100.0)
	if _bar != null:
		_bar.value = pct
	if _stage_label != null:
		_stage_label.text = status_text
	if _pct_label != null:
		_pct_label.text = "%d%%" % int(round(pct))
