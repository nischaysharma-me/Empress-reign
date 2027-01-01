extends Node3D

# DOOM vs EMPRESS REIGN — Native Godot 4.8 Mobile Battle Royale
# Reuses Blender-optimized GLBs (res://assets/models/doctor_doom.glb & sorceress.glb)
# with native MultiMesh fireballs/sparks, sky-drop 5s lock, and full signature powers.

const ARENA_RADIUS := 72.0
const MAX_PROJECTILES := 120
const MAX_SPARKS := 200

const DOOM_SCENE := "res://assets/models/doctor_doom.glb"
const EMPRESS_SCENE := "res://assets/models/sorceress.glb"
const TARGET_CHAR_HEIGHT := 2.45

const FORCEFIELD_SHADER := preload("res://shaders/forcefield.gdshader")
const VOID_DOME_SHADER := preload("res://shaders/void_dome.gdshader")
const STORM_WALL_SHADER := preload("res://shaders/storm_wall.gdshader")

var _pbr := PBRLibrary.new()

var _state := "title" # title | playing | ended
var _selected_char := "doom" # doom | empress
var _selected_mode := "royale" # royale | duel | practice
var _elapsed := 0.0
var _drop_timer := 0.0
var _last_drop_sec := 0
var _storm_radius := 76.0
var _storm_center := Vector2.ZERO
var _auto_fire := false

# Camera state
var _cam: Camera3D
var _cam_yaw := 0.0
var _cam_pitch := 0.25
var _cam_follow := Vector3.ZERO
var _cam_ready := false
var _shake := 0.0
var _mouse_captured := false

# Entities
var _fighters: Array[Dictionary] = []
var _player: Dictionary = {}
var _clones: Array[Dictionary] = []
var _golems: Array[Dictionary] = []
var _voids: Array[Dictionary] = []
var _obstacles: Array[Vector3] = [] # x, z, radius
var _storm_ring: MeshInstance3D

# MultiMesh pooled projectiles & sparks (1 draw call each!)
var _proj_mm: MultiMesh
var _proj_data: Array[Dictionary] = []
var _proj_cursor := 0
var _spark_mm: MultiMesh
var _spark_data: Array[Dictionary] = []
var _spark_cursor := 0

# UI nodes
var _ui_root: Control
var _title_panel: Control
var _hud_panel: Control
var _end_panel: Control
var _drop_badge: PanelContainer
var _drop_label: Label
var _alive_label: Label
var _hp_bar: ProgressBar
var _sh_bar: ProgressBar
var _banner_label: Label
var _banner_timer := 0.0
var _end_label: Label
var _sig_buttons: Array[Button] = []

func _ready() -> void:
	_build_environment()
	_build_arena()
	_build_multimesh_pools()
	_build_camera()
	_build_ui()
	_show_title()

func _build_environment() -> void:
	var we := WorldEnvironment.new()
	we.environment = _pbr.build_citadel_environment()
	add_child(we)

	# Cool moonlit key light with crisp shadows
	var moon := DirectionalLight3D.new()
	moon.light_energy = 2.0
	moon.light_color = Color(0.92, 0.96, 1.0)
	moon.shadow_enabled = true
	add_child(moon)
	moon.look_at_from_position(Vector3(36, 72, 32), Vector3.ZERO, Vector3.UP)

	# Emerald Latverian rim light (highlights Doom armor bevels)
	var rim_doom := DirectionalLight3D.new()
	rim_doom.light_energy = 0.85
	rim_doom.light_color = Color(0.18, 0.96, 0.55)
	add_child(rim_doom)
	rim_doom.look_at_from_position(Vector3(-48, 28, -40), Vector3.ZERO, Vector3.UP)

	# Astral violet fill rim (highlights Empress silk, brass & hair)
	var rim_emp := DirectionalLight3D.new()
	rim_emp.light_energy = 0.65
	rim_emp.light_color = Color(0.76, 0.45, 1.0)
	add_child(rim_emp)
	rim_emp.look_at_from_position(Vector3(46, 22, -34), Vector3.ZERO, Vector3.UP)

func _build_arena() -> void:
	# Carved obsidian / Latverian citadel stone PBR floor + real Jolt StaticBody3D collider
	var ground_mat := _pbr.build_arena_stone_material(Vector3(18, 18, 1))
	var ground_body := StaticBody3D.new()
	ground_body.name = "ArenaGround"
	ground_body.collision_layer = 1
	ground_body.collision_mask = 0
	ground_body.position.y = -2.0
	add_child(ground_body)

	var ground := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = ARENA_RADIUS + 4.0
	cyl.bottom_radius = ARENA_RADIUS + 10.0
	cyl.height = 4.0
	cyl.radial_segments = 64
	ground.mesh = cyl
	ground.material_override = ground_mat
	ground_body.add_child(ground)

	var ground_col := CollisionShape3D.new()
	var ground_shape := CylinderShape3D.new()
	ground_shape.radius = ARENA_RADIUS + 4.0
	ground_shape.height = 4.0
	ground_col.shape = ground_shape
	ground_body.add_child(ground_col)

	# Invisible physical arena boundary wall (24 angled box panels around ARENA_RADIUS)
	var wall_body := StaticBody3D.new()
	wall_body.name = "ArenaWall"
	wall_body.collision_layer = 1
	wall_body.collision_mask = 0
	add_child(wall_body)
	var segs := 24
	var seg_len := (TAU * ARENA_RADIUS) / float(segs) + 1.2
	var wall_shape := BoxShape3D.new()
	wall_shape.size = Vector3(seg_len, 28.0, 2.0)
	for s in range(segs):
		var a := (float(s) / float(segs)) * TAU
		var wc := CollisionShape3D.new()
		wc.shape = wall_shape
		wc.position = Vector3(cos(a) * (ARENA_RADIUS + 1.0), 14.0, sin(a) * (ARENA_RADIUS + 1.0))
		wc.rotation.y = -a + PI * 0.5
		wall_body.add_child(wc)

	# Forged dark steel outer arena rim
	var steel_mat := _pbr.build_forged_metal_material()
	var outer_rim := MeshInstance3D.new()
	var ot := TorusMesh.new()
	ot.inner_radius = ARENA_RADIUS + 1.5
	ot.outer_radius = ARENA_RADIUS + 4.4
	ot.rings = 64
	ot.ring_segments = 16
	outer_rim.mesh = ot
	outer_rim.material_override = steel_mat
	outer_rim.position.y = 0.25
	add_child(outer_rim)

	# Glowing concentric citadel rune rings
	var emerald_rune := StandardMaterial3D.new()
	emerald_rune.albedo_color = Color(0.16, 0.96, 0.52)
	emerald_rune.emission_enabled = true
	emerald_rune.emission = Color(0.16, 0.96, 0.52)
	emerald_rune.emission_energy_multiplier = 2.0
	var violet_rune := StandardMaterial3D.new()
	violet_rune.albedo_color = Color(0.72, 0.35, 1.0)
	violet_rune.emission_enabled = true
	violet_rune.emission = Color(0.72, 0.35, 1.0)
	violet_rune.emission_energy_multiplier = 1.8

	for spec in [[9.0, 9.45, emerald_rune], [28.0, 28.35, violet_rune], [48.0, 48.35, emerald_rune]]:
		var ring_m := MeshInstance3D.new()
		var ct := TorusMesh.new()
		ct.inner_radius = spec[0]
		ct.outer_radius = spec[1]
		ct.rings = 64
		ring_m.mesh = ct
		ring_m.material_override = spec[2]
		ring_m.position.y = 0.04
		add_child(ring_m)

	# Ring of carved obsidian citadel pillars with forged steel bands & glowing braziers
	var pillar_mat := _pbr.build_pillar_stone_material()
	var pmesh := CylinderMesh.new()
	pmesh.top_radius = 1.9
	pmesh.bottom_radius = 2.4
	pmesh.height = 14.0
	pmesh.radial_segments = 8
	var band_mesh := TorusMesh.new()
	band_mesh.inner_radius = 1.85
	band_mesh.outer_radius = 2.25
	band_mesh.rings = 16
	var brazier_mesh := SphereMesh.new()
	brazier_mesh.radius = 0.65
	brazier_mesh.height = 1.3

	for i in range(10):
		var a := (float(i) / 10.0) * TAU
		var r := 28.0 if i % 2 == 0 else 48.0
		var px := cos(a) * r
		var pz := sin(a) * r

		var pbody := StaticBody3D.new()
		pbody.collision_layer = 1
		pbody.collision_mask = 0
		pbody.position = Vector3(px, 7.0, pz)
		add_child(pbody)

		var pcol := CollisionShape3D.new()
		var pshape := CylinderShape3D.new()
		pshape.radius = 2.35
		pshape.height = 14.0
		pcol.shape = pshape
		pbody.add_child(pcol)

		var m := MeshInstance3D.new()
		m.mesh = pmesh
		m.material_override = pillar_mat
		pbody.add_child(m)

		var band := MeshInstance3D.new()
		band.mesh = band_mesh
		band.material_override = steel_mat
		band.position = Vector3(0, 4.2, 0)
		pbody.add_child(band)

		var rune_col: StandardMaterial3D = emerald_rune if i % 2 == 0 else violet_rune
		var orb := MeshInstance3D.new()
		orb.mesh = brazier_mesh
		orb.material_override = rune_col
		orb.position = Vector3(0, 7.8, 0)
		pbody.add_child(orb)

		_obstacles.append(Vector3(px, pz, 2.6))

	# Stepped obsidian plinths & sloped ramps around the dais (showcases Foot IK & Ground Alignment!)
	var step_mat := _pbr.build_pillar_stone_material()
	for i in range(4):
		var a := float(i) * (PI * 0.5) + PI * 0.25
		var dist := 15.5
		var rx := cos(a) * dist
		var rz := sin(a) * dist

		# Low broad platform
		var plat := StaticBody3D.new()
		plat.collision_layer = 1
		plat.collision_mask = 0
		plat.position = Vector3(rx, 0.35, rz)
		plat.rotation.y = -a
		add_child(plat)
		var pm := MeshInstance3D.new()
		var pbm := BoxMesh.new()
		pbm.size = Vector3(5.0, 0.70, 5.2)
		pm.mesh = pbm
		pm.material_override = step_mat
		plat.add_child(pm)
		var pc := CollisionShape3D.new()
		var pbs := BoxShape3D.new()
		pbs.size = pbm.size
		pc.shape = pbs
		plat.add_child(pc)

		# Smooth sloped stone ramp leading up onto each platform
		var ramp := StaticBody3D.new()
		ramp.collision_layer = 1
		ramp.collision_mask = 0
		var ramp_d := 11.4
		ramp.position = Vector3(cos(a) * ramp_d, 0.22, sin(a) * ramp_d)
		ramp.rotation = Vector3(0.0, -a, 0.19) # ~11 deg slope matching MAX_SLOPE_TILT_RAD
		add_child(ramp)
		var rm := MeshInstance3D.new()
		var rbm := BoxMesh.new()
		rbm.size = Vector3(3.8, 0.44, 4.6)
		rm.mesh = rbm
		rm.material_override = step_mat
		ramp.add_child(rm)
		var rc := CollisionShape3D.new()
		var rbs := BoxShape3D.new()
		rbs.size = rbm.size
		rc.shape = rbs
		ramp.add_child(rc)

	# Animated arcane storm barrier wall
	var storm_mat := ShaderMaterial.new()
	storm_mat.shader = STORM_WALL_SHADER

	_storm_ring = MeshInstance3D.new()
	var scyl := CylinderMesh.new()
	scyl.top_radius = 1.0
	scyl.bottom_radius = 1.0
	scyl.height = 38.0
	scyl.cap_top = false
	scyl.cap_bottom = false
	scyl.radial_segments = 64
	_storm_ring.mesh = scyl
	_storm_ring.material_override = storm_mat
	_storm_ring.position.y = 19.0
	add_child(_storm_ring)

func _build_multimesh_pools() -> void:
	# 1. Native MultiMesh Fireballs (1 draw call for all 120 fireballs!)
	var p_mmi := MultiMeshInstance3D.new()
	_proj_mm = MultiMesh.new()
	_proj_mm.transform_format = MultiMesh.TRANSFORM_3D
	_proj_mm.use_colors = true
	_proj_mm.instance_count = MAX_PROJECTILES
	var psph := SphereMesh.new()
	psph.radius = 0.45
	psph.height = 0.9
	psph.radial_segments = 10
	psph.rings = 6
	var pmat := StandardMaterial3D.new()
	pmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pmat.vertex_color_use_as_albedo = true
	psph.material = pmat
	_proj_mm.mesh = psph
	p_mmi.multimesh = _proj_mm
	add_child(p_mmi)

	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -100, 0))
	for i in range(MAX_PROJECTILES):
		_proj_mm.set_instance_transform(i, hidden)
		_proj_mm.set_instance_color(i, Color.WHITE)
		_proj_data.append({"active": false, "pos": Vector3.ZERO, "vel": Vector3.ZERO, "life": 0.0, "dmg": 18.0, "radius": 0.45, "splash": 0.0, "owner": null, "color": Color.WHITE})

	# 2. Native MultiMesh Sparks (1 draw call for all 200 sparks!)
	var s_mmi := MultiMeshInstance3D.new()
	_spark_mm = MultiMesh.new()
	_spark_mm.transform_format = MultiMesh.TRANSFORM_3D
	_spark_mm.use_colors = true
	_spark_mm.instance_count = MAX_SPARKS
	var sbox := BoxMesh.new()
	sbox.size = Vector3(0.24, 0.24, 0.24)
	var smat := StandardMaterial3D.new()
	smat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	smat.vertex_color_use_as_albedo = true
	sbox.material = smat
	_spark_mm.mesh = sbox
	s_mmi.multimesh = _spark_mm
	add_child(s_mmi)

	for i in range(MAX_SPARKS):
		_spark_mm.set_instance_transform(i, hidden)
		_spark_mm.set_instance_color(i, Color.WHITE)
		_spark_data.append({"active": false, "pos": Vector3.ZERO, "vel": Vector3.ZERO, "life": 0.0, "max_life": 0.35})

func _build_camera() -> void:
	_cam = Camera3D.new()
	_cam.fov = 62.0
	_cam.far = 280.0
	add_child(_cam)
	_cam.current = true

func _build_ui() -> void:
	var cl := CanvasLayer.new()
	add_child(cl)
	_ui_root = Control.new()
	_ui_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	_ui_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	cl.add_child(_ui_root)

	# --- Title Screen ---
	_title_panel = PanelContainer.new()
	_title_panel.set_anchors_preset(Control.PRESET_CENTER)
	_title_panel.custom_minimum_size = Vector2(460, 290)
	_title_panel.position = Vector2(-230, -145)
	_ui_root.add_child(_title_panel)

	var tv := VBoxContainer.new()
	tv.add_theme_constant_override("separation", 12)
	_title_panel.add_child(tv)

	var title := Label.new()
	title.text = "DOOM vs EMPRESS REIGN\nGodot 4.8 Mobile Edition"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 24)
	tv.add_child(title)

	var char_row := HBoxContainer.new()
	char_row.alignment = BoxContainer.ALIGNMENT_CENTER
	char_row.add_theme_constant_override("separation", 12)
	tv.add_child(char_row)

	var btn_doom := Button.new()
	btn_doom.text = "DOCTOR DOOM"
	btn_doom.pressed.connect(func(): _selected_char = "doom"; _show_banner("SELECTED: DOCTOR DOOM", 1.0))
	char_row.add_child(btn_doom)

	var btn_emp := Button.new()
	btn_emp.text = "EMPRESS REIGN"
	btn_emp.pressed.connect(func(): _selected_char = "empress"; _show_banner("SELECTED: EMPRESS REIGN", 1.0))
	char_row.add_child(btn_emp)

	var mode_row := HBoxContainer.new()
	mode_row.alignment = BoxContainer.ALIGNMENT_CENTER
	mode_row.add_theme_constant_override("separation", 8)
	tv.add_child(mode_row)
	for m in ["royale", "duel", "practice"]:
		var mb := Button.new()
		mb.text = m.to_upper()
		var mode_val: String = m
		mb.pressed.connect(func(): _selected_mode = mode_val; _show_banner("MODE: " + mode_val.to_upper(), 0.9))
		mode_row.add_child(mb)

	var play_btn := Button.new()
	play_btn.text = "ENTER THE ARENA"
	play_btn.custom_minimum_size = Vector2(220, 44)
	play_btn.pressed.connect(_start_match)
	tv.add_child(play_btn)

	# --- In-Game HUD ---
	_hud_panel = Control.new()
	_hud_panel.set_anchors_preset(Control.PRESET_FULL_RECT)
	_hud_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ui_root.add_child(_hud_panel)

	_alive_label = Label.new()
	_alive_label.position = Vector2(24, 18)
	_alive_label.add_theme_font_size_override("font_size", 20)
	_hud_panel.add_child(_alive_label)

	_hp_bar = ProgressBar.new()
	_hp_bar.position = Vector2(24, 50)
	_hp_bar.size = Vector2(220, 20)
	_hp_bar.max_value = 160
	_hud_panel.add_child(_hp_bar)

	_sh_bar = ProgressBar.new()
	_sh_bar.position = Vector2(24, 74)
	_sh_bar.size = Vector2(220, 14)
	_sh_bar.max_value = 115
	_hud_panel.add_child(_sh_bar)

	_drop_badge = PanelContainer.new()
	_drop_badge.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_drop_badge.position = Vector2(-170, 20)
	_drop_badge.custom_minimum_size = Vector2(340, 52)
	_drop_label = Label.new()
	_drop_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_drop_label.text = "DROPPING IN 5\nLOOK AROUND • POWERS LOCKED"
	_drop_badge.add_child(_drop_label)
	_hud_panel.add_child(_drop_badge)

	# Signature Power Buttons (Bottom Center)
	var sig_row := HBoxContainer.new()
	sig_row.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	sig_row.position = Vector2(-280, -64)
	sig_row.add_theme_constant_override("separation", 8)
	_hud_panel.add_child(sig_row)
	for i in range(5):
		var sb := Button.new()
		sb.custom_minimum_size = Vector2(104, 42)
		var idx := i
		sb.pressed.connect(func(): _trigger_signature(idx))
		sig_row.add_child(sb)
		_sig_buttons.append(sb)

	# Banner
	_banner_label = Label.new()
	_banner_label.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_banner_label.position = Vector2(-240, 96)
	_banner_label.custom_minimum_size = Vector2(480, 32)
	_banner_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_banner_label.add_theme_font_size_override("font_size", 20)
	_ui_root.add_child(_banner_label)

	# End screen
	_end_panel = PanelContainer.new()
	_end_panel.set_anchors_preset(Control.PRESET_CENTER)
	_end_panel.custom_minimum_size = Vector2(340, 140)
	_end_panel.position = Vector2(-170, -70)
	var ev := VBoxContainer.new()
	ev.alignment = BoxContainer.ALIGNMENT_CENTER
	ev.add_theme_constant_override("separation", 12)
	_end_panel.add_child(ev)
	_end_label = Label.new()
	_end_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_end_label.add_theme_font_size_override("font_size", 22)
	ev.add_child(_end_label)
	var replay := Button.new()
	replay.text = "PLAY AGAIN"
	replay.pressed.connect(_show_title)
	ev.add_child(replay)
	_ui_root.add_child(_end_panel)

func _show_title() -> void:
	_clear_match()
	_state = "title"
	_title_panel.visible = true
	_hud_panel.visible = false
	_end_panel.visible = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_mouse_captured = false

func _clear_match() -> void:
	for f in _fighters:
		if is_instance_valid(f.root): f.root.queue_free()
	_fighters.clear()
	for c in _clones:
		if is_instance_valid(c.root): c.root.queue_free()
	_clones.clear()
	for g in _golems:
		if is_instance_valid(g.root): g.root.queue_free()
	_golems.clear()
	for v in _voids:
		if is_instance_valid(v.root): v.root.queue_free()
	_voids.clear()
	_player = {}
	_drop_timer = 0.0
	_drop_badge.visible = false
	_storm_radius = ARENA_RADIUS + 4.0
	_cam_ready = false
	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -100, 0))
	for i in range(MAX_PROJECTILES):
		_proj_data[i].active = false
		_proj_mm.set_instance_transform(i, hidden)
	for i in range(MAX_SPARKS):
		_spark_data[i].active = false
		_spark_mm.set_instance_transform(i, hidden)

func _spawn_fighter(id: String, name_str: String, is_player: bool, pos: Vector3, yaw: float, sky_drop: bool) -> Dictionary:
	# Real Godot Jolt Physics CharacterBody3D + CapsuleShape3D
	var root := CharacterBody3D.new()
	root.position = pos
	root.rotation.y = yaw
	root.collision_layer = 2
	root.collision_mask = 3 # collides with world (1) and other fighters/minions (2)
	root.floor_snap_length = 0.35
	root.floor_max_angle = deg_to_rad(50.0)
	add_child(root)

	var col := CollisionShape3D.new()
	var cap_shape := CapsuleShape3D.new()
	cap_shape.radius = 0.62
	cap_shape.height = 2.40
	col.shape = cap_shape
	col.position.y = 1.20
	root.add_child(col)

	var path := DOOM_SCENE if id == "doom" else EMPRESS_SCENE
	var res := load(path) as PackedScene
	var model: Node3D
	var anim: AnimationPlayer = null
	if res:
		model = res.instantiate()
		model.rotation.y = PI # align Blender +Z forward with Godot -Z forward
		root.add_child(model)
		# Normalize height to 2.45m and ground boots cleanly at y=0
		_normalize_model(model)
		# Apply full procedural PBR texture sets (albedo/normal/roughness/metallic/rim/clearcoat/emission)
		_pbr.apply_character_pbr(model, id, false)
		anim = _find_anim_player(model)
		if anim:
			_configure_animation_loops(anim)
			if anim.has_animation("Idle"):
				anim.play("Idle", 0.0)
	else:
		model = MeshInstance3D.new()
		var cap := CapsuleMesh.new()
		(model as MeshInstance3D).mesh = cap
		model.position.y = 1.0
		root.add_child(model)

	# Attach Foot IK, Ground Alignment, Head Look-At, Spring Bones & Cloth Collision rig
	var rig: CharacterRigController = null
	if res:
		rig = CharacterRigController.new()
		rig.name = "CharacterRig"
		root.add_child(rig)
		rig.setup(root, model, id)

	# Glowing ground aura ring under fighter
	var aura := MeshInstance3D.new()
	var ar := TorusMesh.new()
	ar.inner_radius = 0.78
	ar.outer_radius = 0.96
	ar.rings = 32
	var amat := StandardMaterial3D.new()
	var accent := Color(0.15, 0.96, 0.52) if id == "doom" else Color(0.78, 0.48, 1.0)
	amat.albedo_color = accent
	amat.emission_enabled = true
	amat.emission = accent
	amat.emission_energy_multiplier = 1.8
	amat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	aura.mesh = ar
	aura.material_override = amat
	aura.position.y = 0.05
	root.add_child(aura)

	# Real-time GLSL Hexagonal Energy Forcefield dome (port of src/forcefield.js)
	var sh_mesh := MeshInstance3D.new()
	var sh_sph := SphereMesh.new()
	sh_sph.radius = 1.78
	sh_sph.height = 3.56
	sh_sph.radial_segments = 28
	sh_sph.rings = 20
	var sh_mat := ShaderMaterial.new()
	sh_mat.shader = FORCEFIELD_SHADER
	sh_mat.set_shader_parameter("base_color", accent)
	sh_mat.set_shader_parameter("rim_color", Color(1.0, 0.82, 0.40) if id == "doom" else Color(1.0, 0.88, 0.40))
	sh_mat.set_shader_parameter("overcharge", 0.0)
	sh_mat.set_shader_parameter("opacity", 0.86)
	sh_mesh.mesh = sh_sph
	sh_mesh.material_override = sh_mat
	sh_mesh.position.y = 1.25
	sh_mesh.visible = false
	root.add_child(sh_mesh)

	var f := {
		"id": id,
		"name": name_str,
		"is_player": is_player,
		"root": root,
		"model": model,
		"anim": anim,
		"rig": rig,
		"shield_mesh": sh_mesh,
		"pos": pos,
		"vel": Vector3.ZERO,
		"yaw": yaw,
		"hp": 160.0 if id == "doom" else 145.0,
		"max_hp": 160.0 if id == "doom" else 145.0,
		"shield": 100.0 if id == "doom" else 115.0,
		"max_shield": 100.0 if id == "doom" else 115.0,
		"alive": true,
		"sky_dropping": sky_drop,
		"fly_timer": 0.0,
		"dim_timer": 0.0,
		"shield_timer": 0.0,
		"inf_shield_timer": 0.0,
		"revive_available": id == "empress",
		"primary_cd": 0.0,
		"heavy_cd": 0.0,
		"ult_cd": 0.0,
		"sig_cds": [0.0, 0.0, 0.0, 0.0, 0.0],
		"anim_lock": 0.0,
		"ai_strafe": 1.0 if randf() > 0.5 else -1.0,
		"ai_timer": randf_range(1.0, 2.5)
	}
	_fighters.append(f)
	return f

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node
	for ch in node.get_children():
		var found := _find_anim_player(ch)
		if found:
			return found
	return null

func _configure_animation_loops(anim: AnimationPlayer) -> void:
	# GLB clips default to LOOP_NONE in Godot — set LOOP_LINEAR on looping locomotion clips
	# so Idle, Walk, Run, and Fly_Hover never freeze after one cycle!
	for n in anim.get_animation_list():
		var clip: Animation = anim.get_animation(n)
		if clip == null:
			continue
		if n in ["Idle", "Walk", "Run", "Fly_Hover"]:
			clip.loop_mode = Animation.LOOP_LINEAR
		else:
			clip.loop_mode = Animation.LOOP_NONE

func _normalize_model(model: Node3D) -> void:
	var bounds := _compute_mesh_aabb(model, Transform3D.IDENTITY)
	if bounds.size.y > 0.001:
		var s := TARGET_CHAR_HEIGHT / bounds.size.y
		model.scale = Vector3.ONE * s
		var scaled := _compute_mesh_aabb(model, Transform3D(Basis.from_scale(Vector3.ONE * s), Vector3.ZERO))
		model.position.y = -scaled.position.y + 0.02

func _compute_mesh_aabb(node: Node, xf: Transform3D) -> AABB:
	var cur := xf
	if node is Node3D:
		cur = xf * (node as Node3D).transform
	var result := AABB()
	var has_any := false
	if node is MeshInstance3D and node.mesh != null:
		var local_box: AABB = node.mesh.get_aabb()
		var t_box := cur * local_box
		result = t_box
		has_any = true
	for ch in node.get_children():
		var child_box := _compute_mesh_aabb(ch, cur)
		if child_box.size.length_squared() > 0.0:
			if has_any:
				result = result.merge(child_box)
			else:
				result = child_box
				has_any = true
	return result

func _start_match() -> void:
	_clear_match()
	_state = "playing"
	_title_panel.visible = false
	_hud_panel.visible = true
	_end_panel.visible = false
	_storm_radius = ARENA_RADIUS + 4.0

	var rival := "empress" if _selected_char == "doom" else "doom"
	var is_royale := _selected_mode == "royale"

	if _selected_mode == "practice":
		_player = _spawn_fighter(_selected_char, _selected_char.to_upper(), true, Vector3(0, 0, 12), 0.0, false)
	elif _selected_mode == "duel":
		_player = _spawn_fighter(_selected_char, _selected_char.to_upper(), true, Vector3(-16, 0, 0), -PI * 0.5, false)
		_spawn_fighter(rival, rival.to_upper(), false, Vector3(16, 0, 0), PI * 0.5, false)
	else:
		# Battle Royale Sky-Drop with 5s look-around & weapons lock!
		var roster := [_selected_char, rival, "doom", "empress"]
		var count := roster.size()
		for i in range(count):
			var a := (float(i) / float(count)) * TAU
			var px := cos(a) * 44.0
			var pz := sin(a) * 44.0
			var dy := 44.0 if i == 0 else randf_range(38.0, 50.0)
			var yaw := atan2(px, pz)
			var f := _spawn_fighter(roster[i], roster[i].to_upper() + ("" if i < 2 else " %d" % i), i == 0, Vector3(px, dy, pz), yaw, true)
			if i == 0:
				_player = f
				_cam_yaw = yaw
		_drop_timer = 5.0
		_last_drop_sec = 5
		_drop_badge.visible = true
		_show_banner("SKY DROP — 5 SECONDS TO LOOK AROUND!", 1.8)

	_update_sig_labels()
	if not DisplayServer.is_touchscreen_available():
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		_mouse_captured = true

func _update_sig_labels() -> void:
	if _player.is_empty(): return
	var names := ["1 VOID", "2 SWAP", "3 FIRE", "4 CLONE", "5 INF"] if _player.id == "doom" else ["1 DIM", "2 FLY", "3 GOLEM", "4 FIRE", "5 REVIVE"]
	for i in range(5):
		_sig_buttons[i].text = names[i]

func _input(event: InputEvent) -> void:
	if _state != "playing": return
	if event is InputEventMouseMotion and _mouse_captured:
		_cam_yaw -= event.relative.x * 0.0032
		_cam_pitch = clamp(_cam_pitch + event.relative.y * 0.0028, -0.35, 0.95)
	elif event is InputEventMouseButton and event.pressed:
		if not _mouse_captured and not DisplayServer.is_touchscreen_available():
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			_mouse_captured = true
		elif event.button_index == MOUSE_BUTTON_LEFT:
			_try_primary(_player)
		elif event.button_index == MOUSE_BUTTON_RIGHT:
			_try_heavy(_player)
	elif event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_ESCAPE:
				Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
				_mouse_captured = false
			KEY_1: _trigger_signature(0)
			KEY_2: _trigger_signature(1)
			KEY_3: _trigger_signature(2)
			KEY_4: _trigger_signature(3)
			KEY_5: _trigger_signature(4)
			KEY_E: _try_heavy(_player)
			KEY_Q: _try_ult(_player)
			KEY_Z:
				_auto_fire = not _auto_fire
				_show_banner("AUTO-FIRE: %s" % ("ON" if _auto_fire else "OFF"), 1.0)
			KEY_R:
				if _selected_mode == "practice" and not _player.is_empty():
					_player.hp = _player.max_hp
					_player.shield = _player.max_shield
					for i in range(5): _player.sig_cds[i] = 0.0

func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	_elapsed += dt

	if _banner_timer > 0.0:
		_banner_timer -= dt
		if _banner_timer <= 0.0: _banner_label.text = ""

	if _state == "title":
		var a := _elapsed * 0.25
		_cam.position = Vector3(sin(a) * 16.0, 6.5, cos(a) * 16.0)
		_cam.look_at(Vector3(0, 1.5, 0), Vector3.UP)
		return

	if _state != "playing": return
	_update_camera(dt)
	_update_hud()

func _physics_process(delta: float) -> void:
	if _state != "playing": return
	var dt := minf(delta, 0.05)

	# 5s sky-drop lock countdown
	if _drop_timer > 0.0:
		_drop_timer = maxf(0.0, _drop_timer - dt)
		var sec := int(ceil(_drop_timer))
		if sec != _last_drop_sec and sec > 0:
			_last_drop_sec = sec
		_drop_label.text = "DROPPING IN %d\nLOOK AROUND • POWERS LOCKED" % max(1, sec)
		if _drop_timer <= 0.0:
			_drop_badge.visible = false
			_show_banner("ARENA LIVE — FIGHT!", 1.6)

	# Storm shrink
	if _selected_mode != "practice":
		_storm_radius = maxf(12.0, _storm_radius - dt * (1.2 if _selected_mode == "duel" else 0.7))
		_storm_ring.scale = Vector3(_storm_radius, 1.0, _storm_radius)

	_update_player(dt)
	_update_fighters(dt)
	_update_voids(dt)
	_update_clones_and_golems(dt)
	_update_projectiles(dt)
	_update_sparks(dt)

func _update_player(dt: float) -> void:
	if _player.is_empty() or not _player.alive: return
	var move := Vector3.ZERO
	var fwd := Vector3(-sin(_cam_yaw), 0, -cos(_cam_yaw))
	var right := Vector3(cos(_cam_yaw), 0, -sin(_cam_yaw))
	if Input.is_key_pressed(KEY_W): move += fwd
	if Input.is_key_pressed(KEY_S): move -= fwd
	if Input.is_key_pressed(KEY_D): move += right
	if Input.is_key_pressed(KEY_A): move -= right
	if move.length_squared() > 0.001:
		move = move.normalized()
	var spd := 15.5 if _player.fly_timer > 0.0 else 12.8
	_player.vel.x = lerp(_player.vel.x, move.x * spd, minf(1.0, dt * 11.0))
	_player.vel.z = lerp(_player.vel.z, move.z * spd, minf(1.0, dt * 11.0))
	var pbody: CharacterBody3D = _player.root
	if Input.is_key_pressed(KEY_SPACE) and pbody.is_on_floor() and _player.fly_timer <= 0.0:
		_player.vel.y = 11.2
	elif _player.fly_timer > 0.0:
		_player.vel.y = 8.0 if Input.is_key_pressed(KEY_SPACE) else (-8.0 if Input.is_key_pressed(KEY_CTRL) else (6.0 - _player.pos.y) * 2.5)
	_player.yaw = _cam_yaw

	if _drop_timer <= 0.0 and _auto_fire and _player.primary_cd <= 0.0:
		_try_primary(_player)

func _update_fighters(dt: float) -> void:
	var alive_players := 0
	for f in _fighters:
		if not f.alive: continue
		alive_players += 1
		f.primary_cd = maxf(0.0, f.primary_cd - dt)
		f.heavy_cd = maxf(0.0, f.heavy_cd - dt)
		f.ult_cd = maxf(0.0, f.ult_cd - dt)
		f.fly_timer = maxf(0.0, f.fly_timer - dt)
		f.dim_timer = maxf(0.0, f.dim_timer - dt)
		f.shield_timer = maxf(0.0, f.shield_timer - dt)
		f.inf_shield_timer = maxf(0.0, f.inf_shield_timer - dt)
		if f.inf_shield_timer > 0.0: f.shield = f.max_shield
		for i in range(5): f.sig_cds[i] = maxf(0.0, f.sig_cds[i] - dt)

		# Enemy inside active Void breaks Mirror Dimension immediately (0 dmg!)
		if f.dim_timer > 0.0 and _inside_enemy_void(f):
			f.dim_timer = 0.0
			_spawn_burst(f.pos + Vector3(0, 1.3, 0), Color(0.85, 0.35, 1.0), 18)
			_show_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.6)

		if not f.is_player:
			_update_ai(f, dt)

		var body: CharacterBody3D = f.root
		var grav: float = ProjectSettings.get_setting("physics/3d/default_gravity", 24.0)
		if f.sky_dropping:
			f.vel.y = -9.6
		elif f.fly_timer <= 0.0:
			if not body.is_on_floor():
				f.vel.y -= grav * dt
			elif f.vel.y < 0.0:
				f.vel.y = -0.25

		# Apply any teleport/swap position updates cleanly before Jolt move_and_slide()
		if body.global_position.distance_squared_to(f.pos) > 0.04:
			body.global_position = f.pos
		body.velocity = f.vel
		body.move_and_slide()
		f.pos = body.global_position
		f.vel = body.velocity

		if f.sky_dropping and body.is_on_floor():
			f.sky_dropping = false
			f.vel.y = 0.0
			_spawn_burst(f.pos + Vector3(0, 0.2, 0), Color(0.75, 0.85, 1.0), 10)
			if f.is_player: _shake = 0.25

		f.root.rotation.y = f.yaw
		f.root.visible = f.is_player or f.dim_timer <= 0.0
		f.shield_mesh.visible = f.root.visible and (f.shield_timer > 0.0 or f.inf_shield_timer > 0.0)
		if f.shield_mesh.visible and f.shield_mesh.material_override is ShaderMaterial:
			(f.shield_mesh.material_override as ShaderMaterial).set_shader_parameter("overcharge", 1.0 if f.inf_shield_timer > 0.0 else 0.0)

		# Multi-clip skeletal animation switcher with speed coupling
		var hspd := Vector2(f.vel.x, f.vel.z).length()
		if f.anim:
			if f.anim_lock > 0.0:
				f.anim_lock -= dt
			else:
				var target := "Idle"
				var spd_scale := 1.0
				if f.fly_timer > 0.0 and f.anim.has_animation("Fly_Hover"):
					target = "Fly_Hover"
				elif (f.sky_dropping or f.pos.y > 0.35) and f.anim.has_animation("Jump"):
					target = "Jump"
				elif hspd >= 7.8 and f.anim.has_animation("Run"):
					target = "Run"
					spd_scale = clampf(hspd / 11.5, 0.85, 1.38)
				elif hspd >= 0.8 and f.anim.has_animation("Walk"):
					target = "Walk"
					spd_scale = clampf(hspd / 5.5, 0.78, 1.35)
				f.anim.speed_scale = spd_scale
				if f.anim.current_animation != target and f.anim.has_animation(target):
					f.anim.play(target, 0.16)

		# Update procedural rig: Foot IK, Ground Alignment, Head Look-At, Spring Bones & Cloth Collision
		if f.rig != null:
			var look_pos := Vector3.ZERO
			var has_target := false
			var best_d := 46.0
			for o in _fighters:
				if not o.alive or o == f or o.dim_timer > 0.0: continue
				var d: float = f.pos.distance_to(o.pos)
				if d < best_d:
					best_d = d
					look_pos = o.pos + Vector3(0.0, 1.92, 0.0)
					has_target = true
			if not has_target and f.is_player:
				look_pos = _cam.global_position + (-_cam.global_transform.basis.z * 20.0)
				has_target = true
			(f.rig as CharacterRigController).update_physics(dt, look_pos, has_target, body.is_on_floor(), f.fly_timer > 0.0 or f.sky_dropping, hspd)

		# Storm damage
		if _selected_mode != "practice" and Vector2(f.pos.x, f.pos.z).length() > _storm_radius:
			_apply_damage(f, 8.0 * dt, null, true)

func _update_ai(f: Dictionary, dt: float) -> void:
	f.ai_timer -= dt
	if f.ai_timer <= 0.0:
		f.ai_timer = randf_range(1.2, 2.6)
		if randf() < 0.45: f.ai_strafe *= -1.0

	var target: Dictionary = {}
	var best := INF
	for o in _fighters:
		if not o.alive or o == f or o.dim_timer > 0.0: continue
		var d: float = f.pos.distance_to(o.pos)
		if d < best:
			best = d
			target = o
	if target.is_empty(): return

	var to_t: Vector3 = target.pos - f.pos
	to_t.y = 0.0
	var dist: float = to_t.length()
	if dist > 0.01:
		var dir: Vector3 = to_t / dist
		var perp: Vector3 = Vector3(-dir.z, 0, dir.x) * f.ai_strafe
		var desired: Vector3 = (dir * (1.0 if dist > 18.0 else (-0.7 if dist < 9.0 else 0.0)) + perp * 0.85).normalized()
		f.vel.x = lerp(f.vel.x, desired.x * 8.6, minf(1.0, dt * 7.0))
		f.vel.z = lerp(f.vel.z, desired.z * 8.6, minf(1.0, dt * 7.0))
		f.yaw = lerp_angle(f.yaw, atan2(-dir.x, -dir.z), minf(1.0, dt * 7.0))

	if _drop_timer > 0.0: return
	if dist < 44.0 and f.primary_cd <= 0.0 and randf() < 0.05:
		_try_primary(f)
	if dist < 32.0 and f.heavy_cd <= 0.0 and randf() < 0.02:
		_try_heavy(f)
	if dist < 36.0 and randf() < 0.009:
		_trigger_signature_for(f, randi() % 4)

func _try_primary(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f.alive or f.primary_cd > 0.0: return
	f.primary_cd = 0.24 if f.id == "doom" else 0.22
	var dir := -_cam.global_transform.basis.z.normalized() if f.is_player else Vector3(-sin(f.yaw), 0, -cos(f.yaw))
	var col := Color(0.15, 0.96, 0.52) if f.id == "doom" else Color(0.78, 0.48, 1.0)
	_spawn_projectile(f.pos + Vector3(0, 1.5, 0) + dir * 1.2, dir * 56.0, 16.0, 0.42, 0.0, col, f)
	_play_one_shot(f, "Attack_Primary", 0.35)

func _try_heavy(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f.alive or f.heavy_cd > 0.0: return
	f.heavy_cd = 3.8
	var dir := -_cam.global_transform.basis.z.normalized() if f.is_player else Vector3(-sin(f.yaw), 0, -cos(f.yaw))
	var col := Color(0.35, 1.0, 0.62) if f.id == "doom" else Color(1.0, 0.82, 0.40)
	_spawn_projectile(f.pos + Vector3(0, 1.5, 0) + dir * 1.4, dir * 42.0, 38.0, 0.78, 6.5, col, f)
	_play_one_shot(f, "Attack_Heavy", 0.55)
	if f.is_player: _shake = 0.22

func _try_ult(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f.alive or f.ult_cd > 0.0: return
	f.ult_cd = 16.0
	var col := Color(0.15, 0.96, 0.52) if f.id == "doom" else Color(0.78, 0.48, 1.0)
	for i in range(12):
		var a := (float(i) / 12.0) * TAU
		var d := Vector3(cos(a), 0, sin(a))
		_spawn_projectile(f.pos + Vector3(0, 1.4, 0), d * 40.0, 32.0, 0.62, 5.0, col, f)
	_spawn_burst(f.pos + Vector3(0, 1.2, 0), col, 24)
	_play_one_shot(f, "Attack_Ult", 0.75)
	if f.is_player:
		_shake = 0.45
		_show_banner("DOOMSDAY CATACLYSM!" if f.id == "doom" else "EMPRESS REIGN'S DOMINION!", 1.5)

func _trigger_signature(idx: int) -> void:
	_trigger_signature_for(_player, idx)

func _trigger_signature_for(f: Dictionary, idx: int) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f.alive: return
	if f.sig_cds[idx] > 0.0: return
	if f.id == "doom":
		match idx:
			0: # VOID (-60 dmg, knockback, 20s CD)
				f.sig_cds[0] = 20.0
				_spawn_void(f, f.pos, 9.5, 6.5)
				for o in _fighters:
					if not o.alive or o == f: continue
					var d: float = o.pos.distance_to(f.pos)
					if d <= 9.5:
						if o.dim_timer > 0.0:
							o.dim_timer = 0.0
							_show_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.6)
						else:
							_apply_damage(o, 60.0, f, false)
							var push: Vector3 = (o.pos - f.pos).normalized()
							o.vel += Vector3(push.x * 20.0, 7.5, push.z * 20.0)
				_show_banner("%s: NULL-VOID PULSE (-60)!" % f.name, 1.4)
			1: # SWAP (living only, opposite camera lock)
				f.sig_cds[1] = 8.0
				for o in _fighters:
					if o.alive and o != f and o.dim_timer <= 0.0:
						var old_p: Vector3 = f.pos
						f.pos = o.pos
						o.pos = old_p
						if f.rig != null: (f.rig as CharacterRigController).reset_spring()
						if o.rig != null: (o.rig as CharacterRigController).reset_spring()
						var lock_yaw := atan2(-(old_p.x - f.pos.x), -(old_p.z - f.pos.z))
						f.yaw = lock_yaw
						if f.is_player: _cam_yaw = lock_yaw; _cam_ready = false
						_spawn_burst(f.pos + Vector3(0, 1.2, 0), Color(0.15, 0.96, 0.52), 14)
						break
			2: # FIREBALL x3
				f.sig_cds[2] = 5.0
				var base := -_cam.global_transform.basis.z.normalized() if f.is_player else Vector3(-sin(f.yaw), 0, -cos(f.yaw))
				for k in [-1, 0, 1]:
					var d := base.rotated(Vector3.UP, k * 0.22)
					_spawn_projectile(f.pos + Vector3(0, 1.5, 0), d * 48.0, 34.0, 0.65, 6.0, Color(0.3, 1.0, 0.6), f)
			3: # CLONE (never counted as player!)
				f.sig_cds[3] = 18.0
				if _clones.size() < 4:
					_spawn_minion(_clones, f, Color(0.0, 1.0, 0.65), 1.0)
					_show_banner("DOOMBOT CLONE DEPLOYED!", 1.2)
			4: # INFINITE SHIELD
				f.sig_cds[4] = 18.0
				f.inf_shield_timer = 7.0
				f.shield = f.max_shield
				_show_banner("INFINITE SHIELD ACTIVE!", 1.3)
	else:
		match idx:
			0: # MIRROR DIMENSION (invisible & immune!)
				f.sig_cds[0] = 12.0
				f.dim_timer = 6.0
				if _inside_enemy_void(f):
					f.dim_timer = 0.0
					_show_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.6)
				else:
					_show_banner("MIRROR DIMENSION — INVISIBLE & UNHITTABLE!", 1.5)
			1: # ROYAL FLIGHT
				f.sig_cds[1] = 10.0
				f.fly_timer = 0.0 if f.fly_timer > 0.0 else 7.0
			2: # STONE GOLEMS
				f.sig_cds[2] = 16.0
				if _golems.size() < 4:
					_spawn_minion(_golems, f, Color(0.75, 0.55, 1.0), 1.3)
					_show_banner("STONE GOLEM SUMMONED!", 1.2)
			3: # FIREBALL x5
				f.sig_cds[3] = 5.5
				var base := -_cam.global_transform.basis.z.normalized() if f.is_player else Vector3(-sin(f.yaw), 0, -cos(f.yaw))
				for k in [-2, -1, 0, 1, 2]:
					var d := base.rotated(Vector3.UP, k * 0.16)
					_spawn_projectile(f.pos + Vector3(0, 1.5, 0), d * 54.0, 26.0, 0.52, 4.5, Color(1.0, 0.82, 0.4), f)

func _spawn_void(owner: Dictionary, pos: Vector3, radius: float, life: float) -> void:
	var m := MeshInstance3D.new()
	var sph := SphereMesh.new()
	sph.radius = radius
	sph.height = radius * 2.0
	sph.radial_segments = 32
	sph.rings = 20
	var mat := ShaderMaterial.new()
	mat.shader = VOID_DOME_SHADER
	mat.set_shader_parameter("fade", 1.0)
	m.mesh = sph
	m.material_override = mat
	m.position = Vector3(pos.x, 0.0, pos.z)
	add_child(m)
	_voids.append({"root": m, "mat": mat, "owner": owner, "pos": pos, "radius": radius, "life": life, "max_life": life})

func _inside_enemy_void(f: Dictionary) -> bool:
	for v in _voids:
		if v.owner != f and Vector2(f.pos.x - v.pos.x, f.pos.z - v.pos.z).length() <= v.radius:
			return true
	return false

func _spawn_minion(pool: Array[Dictionary], owner: Dictionary, col: Color, sc: float) -> void:
	var body := CharacterBody3D.new()
	body.collision_layer = 2
	body.collision_mask = 3
	var p: Vector3 = owner.pos + Vector3(randf_range(-3.5, 3.5), 0.1, randf_range(-3.5, 3.5))
	body.position = p
	add_child(body)

	var mcol := CollisionShape3D.new()
	var mcap := CapsuleShape3D.new()
	mcap.radius = 0.55 * sc
	mcap.height = 1.9 * sc
	mcol.shape = mcap
	mcol.position.y = 0.95 * sc
	body.add_child(mcol)

	var m := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.95 * sc, 1.85 * sc, 0.7 * sc)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = col
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = 0.7
	m.mesh = bm
	m.material_override = mat
	m.position.y = 0.95 * sc
	body.add_child(m)
	pool.append({"root": body, "owner": owner, "pos": p, "vel": Vector3.ZERO, "hp": 100.0, "life": 18.0, "cd": 0.6})

func _update_voids(dt: float) -> void:
	for i in range(_voids.size() - 1, -1, -1):
		var v := _voids[i]
		v.life -= dt
		if v.life <= 0.0:
			v.root.queue_free()
			_voids.remove_at(i)
		else:
			if v.has("mat") and v.mat is ShaderMaterial:
				var fade := clampf(v.life / 1.0, 0.0, 1.0)
				(v.mat as ShaderMaterial).set_shader_parameter("fade", fade)
			if v.owner.alive and Vector2(v.owner.pos.x - v.pos.x, v.owner.pos.z - v.pos.z).length() <= v.radius:
				v.owner.hp = minf(v.owner.max_hp, v.owner.hp + 12.0 * dt)

func _update_clones_and_golems(dt: float) -> void:
	var grav: float = ProjectSettings.get_setting("physics/3d/default_gravity", 24.0)
	for pool in [_clones, _golems]:
		for i in range(pool.size() - 1, -1, -1):
			var u: Dictionary = pool[i]
			u.life -= dt
			u.cd -= dt
			if u.hp <= 0.0 or u.life <= 0.0 or not u.owner.alive:
				u.root.queue_free()
				pool.remove_at(i)
				continue
			var ub: CharacterBody3D = u.root
			if not ub.is_on_floor():
				u.vel.y -= grav * dt
			else:
				u.vel.y = -0.2
			ub.velocity = u.vel
			ub.move_and_slide()
			u.pos = ub.global_position
			u.vel = ub.velocity
			for o in _fighters:
				if o.alive and o != u.owner and o.dim_timer <= 0.0:
					if u.cd <= 0.0 and u.pos.distance_to(o.pos) < 42.0:
						u.cd = 1.25
						var d: Vector3 = (o.pos + Vector3(0, 1.3, 0) - (u.pos + Vector3(0, 1.1, 0))).normalized()
						_spawn_projectile(u.pos + Vector3(0, 1.1, 0), d * 48.0, 14.0, 0.36, 0.0, Color(0.85, 0.45, 1.0), u.owner)
					break

func _spawn_projectile(pos: Vector3, vel: Vector3, dmg: float, radius: float, splash: float, col: Color, owner: Dictionary) -> void:
	var idx := _proj_cursor
	_proj_cursor = (_proj_cursor + 1) % MAX_PROJECTILES
	var p := _proj_data[idx]
	p.active = true
	p.pos = pos
	p.vel = vel
	p.dmg = dmg
	p.radius = radius
	p.splash = splash
	p.life = 2.4
	p.owner = owner
	p.color = col
	_proj_mm.set_instance_color(idx, col)

func _update_projectiles(dt: float) -> void:
	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -100, 0))
	var space := get_world_3d().direct_space_state
	for i in range(MAX_PROJECTILES):
		var p := _proj_data[i]
		if not p.active: continue
		p.life -= dt
		var prev_pos: Vector3 = p.pos
		var next_pos: Vector3 = prev_pos + p.vel * dt
		var hit: bool = p.life <= 0.0
		var hit_pos: Vector3 = next_pos

		if not hit and space != null:
			var query := PhysicsRayQueryParameters3D.create(prev_pos, next_pos)
			query.collision_mask = 3
			if p.owner != null and is_instance_valid(p.owner.root):
				query.exclude = [(p.owner.root as CollisionObject3D).get_rid()]
			var res := space.intersect_ray(query)
			if not res.is_empty():
				hit = true
				hit_pos = res["position"]
				var col_obj = res["collider"]
				for f in _fighters:
					if f.alive and f != p.owner and f.dim_timer <= 0.0 and f.root == col_obj:
						_apply_damage(f, p.dmg, p.owner, false)
						break

		p.pos = hit_pos
		if hit:
			if p.splash > 0.0:
				for f in _fighters:
					if f.alive and f != p.owner and f.dim_timer <= 0.0 and f.pos.distance_to(p.pos) <= p.splash:
						_apply_damage(f, p.dmg * 0.5, p.owner, false)
						var push: Vector3 = (f.pos - p.pos).normalized()
						f.vel += Vector3(push.x * 14.0, 5.5, push.z * 14.0)
			_spawn_burst(p.pos, p.color, 10)
			p.active = false
			_proj_mm.set_instance_transform(i, hidden)
		else:
			_proj_mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3.ONE * (p.radius / 0.45)), p.pos))

func _spawn_burst(pos: Vector3, col: Color, count: int) -> void:
	for _i in range(count):
		var idx := _spark_cursor
		_spark_cursor = (_spark_cursor + 1) % MAX_SPARKS
		var s := _spark_data[idx]
		s.active = true
		s.pos = pos
		s.vel = Vector3(randf_range(-12, 12), randf_range(2, 14), randf_range(-12, 12))
		s.life = randf_range(0.22, 0.45)
		s.max_life = s.life
		_spark_mm.set_instance_color(idx, col)

func _update_sparks(dt: float) -> void:
	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -100, 0))
	for i in range(MAX_SPARKS):
		var s := _spark_data[i]
		if not s.active: continue
		s.life -= dt
		if s.life <= 0.0:
			s.active = false
			_spark_mm.set_instance_transform(i, hidden)
		else:
			s.vel.y -= 24.0 * dt
			s.pos += s.vel * dt
			var sc: float = s.life / s.max_life
			_spark_mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3.ONE * sc), s.pos))

func _apply_damage(victim: Dictionary, amount: float, attacker, from_storm: bool) -> void:
	if not victim.alive or victim.dim_timer > 0.0: return
	if victim.inf_shield_timer > 0.0 and not from_storm:
		victim.shield = victim.max_shield
		return
	var rem := amount
	if victim.shield > 0.0 and not from_storm:
		var ab := minf(victim.shield, rem)
		victim.shield -= ab
		rem -= ab
	victim.hp = maxf(0.0, victim.hp - rem)
	if victim.hp <= 0.0:
		if victim.revive_available:
			victim.revive_available = false
			victim.hp = victim.max_hp
			victim.shield = victim.max_shield
			_spawn_burst(victim.pos + Vector3(0, 1.5, 0), Color(1.0, 0.85, 0.3), 24)
			_show_banner("%s REVIVED!" % victim.name, 1.8)
			return
		victim.alive = false
		victim.root.visible = false
		var alive := _fighters.filter(func(f): return f.alive)
		if victim.is_player:
			_end_match("DEFEAT — #%d" % (alive.size() + 1))
		elif alive.size() == 1 and alive[0].is_player:
			_end_match("VICTORY — #1!")

func _end_match(msg: String) -> void:
	_state = "ended"
	_end_label.text = msg
	_end_panel.visible = true
	_hud_panel.visible = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_mouse_captured = false

func _play_one_shot(f: Dictionary, clip: String, dur: float) -> void:
	if f.anim and f.anim.has_animation(clip):
		f.anim.speed_scale = 1.0
		f.anim.play(clip, 0.08)
		f.anim_lock = dur

func _resolve_arena(pos: Vector3, r: float) -> Vector3:
	var p := pos
	var d := Vector2(p.x, p.z).length()
	if d > ARENA_RADIUS - r:
		var s := (ARENA_RADIUS - r) / d
		p.x *= s
		p.z *= s
	for ob in _obstacles:
		var dx := p.x - ob.x
		var dz := p.z - ob.y
		var dist := Vector2(dx, dz).length()
		var min_d := ob.z + r
		if dist < min_d and dist > 0.001:
			p.x = ob.x + (dx / dist) * min_d
			p.z = ob.y + (dz / dist) * min_d
	return p

func _update_camera(dt: float) -> void:
	if _player.is_empty(): return
	var target: Vector3 = _player.pos + Vector3(0, 2.05, 0)
	if not _cam_ready:
		_cam_follow = target
		_cam_ready = true
	else:
		_cam_follow = _cam_follow.lerp(target, 1.0 - exp(-22.0 * dt))
	var right := Vector3(cos(_cam_yaw), 0, -sin(_cam_yaw))
	var offset := Vector3(sin(_cam_yaw) * cos(_cam_pitch) * 8.4, sin(_cam_pitch) * 8.4 + 0.7, cos(_cam_yaw) * cos(_cam_pitch) * 8.4) + right * 0.85
	var pos := _cam_follow + offset
	if _shake > 0.001:
		pos.x += randf_range(-_shake, _shake)
		pos.y += randf_range(-_shake, _shake)
		_shake = maxf(0.0, _shake - dt * 1.9)
	_cam.position = pos
	var fwd := Vector3(-sin(_cam_yaw), -sin(_cam_pitch) * 0.45, -cos(_cam_yaw))
	_cam.look_at(_cam_follow + fwd * 12.0 + right * 0.7, Vector3.UP)

func _update_hud() -> void:
	var alive_count := 0
	for f in _fighters:
		if f.alive: alive_count += 1
	_alive_label.text = "ALIVE: %d" % alive_count
	if not _player.is_empty():
		_hp_bar.max_value = _player.max_hp
		_hp_bar.value = _player.hp
		_sh_bar.max_value = _player.max_shield
		_sh_bar.value = _player.shield

func _show_banner(text: String, dur: float) -> void:
	_banner_label.text = text
	_banner_timer = dur
