class_name VFXManager
extends Node3D

# 5-Stage GPU + Effekseer Plasma Attack VFX Engine for Godot 4.8 Mobile Edition:
#   Stage 1 (CHARGE): Pre-pooled 3D Gyroscopic Plasma Charge Rings + Effekseer charge vortex
#   Stage 2 (SHOOT):  Directional muzzle flash + compression ring + Collimated 3D Plasma Beam + Effekseer discharge
#   Stage 3 (TRAIL):  Single-draw-call MultiMesh 3D Plasma Wake Trail + character-diverse Effekseer ribbon/arc trail
#   Stage 4 (AFFECT): Pre-pooled 3D Orbiting Elemental Affect Shroud + periodic Effekseer status ticks on hit victims
#   Stage 5 (BLAST):  Dual shockwaves + particle burst + Effekseer impact explosion

const MAX_BURSTS := 12
const MAX_RINGS := 16
const MAX_BEAMS := 10
const MAX_FLASHES := 12
const MAX_EFK_EMITTERS := 28
const MAX_CHARGE_RIGS := 10
const MAX_AFFECT_RIGS := 10
const MAX_TRAIL_SEGMENTS := 160

var _bursts: Array[GPUParticles3D] = []
var _burst_cursor := 0
var _rings: Array[Dictionary] = []
var _ring_cursor := 0
var _ring_mesh: TorusMesh
var _beams: Array[Dictionary] = []
var _beam_cursor := 0
var _flashes: Array[Dictionary] = []
var _flash_cursor := 0

var _charge_rigs: Dictionary = {} # owner_key -> Dictionary
var _charge_pool: Array[Dictionary] = []
var _affect_rigs: Dictionary = {} # owner_key -> Dictionary
var _affect_pool: Array[Dictionary] = []

var _trail_mm: MultiMesh
var _trail_slots: Array[Dictionary] = []
var _trail_cursor := 0
var _active_trails := 0

var _efk_effects: Dictionary = {}
var _efk_emitters: Array[Node3D] = []
var _efk_cursor := 0

const EFK_EFFECT_MAP := {
	"unibeam": "res://assets/effects/samples/Laser02.efkefc",
	"laser_heavy": "res://assets/effects/samples/Laser01.efkefc",
	"laser_soft": "res://assets/effects/samples/Laser01_SoftParticle.efkefc",
	"laser_venom": "res://assets/effects/samples/Laser03.efkefc",
	"homing_laser": "res://assets/effects/samples/Homing_Laser01.efkefc",
	"trigger_laser": "res://assets/effects/samples/TriggerLaser.efkefc",
	"spatial_distort": "res://assets/effects/samples/Simple_Distortion.efkefc",
	"ribbon_trail": "res://assets/effects/samples/Simple_Ribbon_Parent.efkefc",
	"fireworks": "res://assets/effects/samples/Simple_Turbulence_Fireworks.efkefc",
	"turb_sparks": "res://assets/effects/samples/Simple_Turbulence_Fireworks.efkefc",
	"lightning_light": "res://assets/effects/effect-materials/ef_lightning01.efkefc",
	"lightning": "res://assets/effects/effect-materials/ef_lightning02.efkefc",
	"lightning_ult": "res://assets/effects/effect-materials/ef_lightning03.efkefc",
	"fire_proj": "res://assets/effects/effect-materials/ef_fire01.efkefc",
	"fire_burst": "res://assets/effects/effect-materials/ef_fire02.efkefc",
	"fire_ult": "res://assets/effects/effect-materials/ef_fire03.efkefc",
	"barrier": "res://assets/effects/effect-materials/ef_barrior01.efkefc",
	"holy": "res://assets/effects/effect-materials/ef_holy01.efkefc",
	"ice_shard": "res://assets/effects/effect-materials/ef_ice01.efkefc",
	"ice": "res://assets/effects/effect-materials/ef_ice02.efkefc",
	"ice_ult": "res://assets/effects/effect-materials/ef_ice03.efkefc",
	"wind_dash": "res://assets/effects/effect-materials/ef_wind01.efkefc",
	"wind_flight": "res://assets/effects/effect-materials/ef_wind02.efkefc",
	"wind_ult": "res://assets/effects/effect-materials/ef_wind03.efkefc",
	"hit": "res://assets/effects/effect-materials/ef_parts_hit01.efkefc",
	"hit_heavy": "res://assets/effects/effect-materials/ef_parts_hit02.efkefc",
	"slash": "res://assets/effects/samples/Simple_Ribbon_Sword.efkefc",
	"ring_big": "res://assets/effects/samples/Simple_Ring_Shape1.efkefc",
	"ring_small": "res://assets/effects/samples/Simple_Ring_Shape2.efkefc",
	"dash": "res://assets/effects/samples/Simple_Track1.efkefc"
}

# Unique 5-Stage Effekseer Plasma Archetypes for all 9 Characters!
const PLASMA_PROFILES := {
	"empress": {
		"archetype": "lightning",
		"label": "LIGHTNING PLASMA",
		"color": Color(0.82, 0.46, 1.0),
		"core_color": Color(1.0, 0.94, 0.56),
		"bolt_scale": Vector3(0.68, 0.68, 2.35),
		"ring_scale": 1.18,
		"is_beam": false,
		"speed": 70.0,
		"charge_efk": "lightning_light",
		"shoot_efk": "lightning",
		"shoot_efk2": "slash",
		"trail_efk": "lightning_light",
		"affect_efk": "lightning_light",
		"blast_efk": "lightning_ult",
		"blast_efk2": "holy",
		"ult_efk": "holy",
		"affect_dur": 1.9
	},
	"doom": {
		"archetype": "spatial",
		"label": "SPATIAL RIFT PLASMA",
		"color": Color(0.15, 0.98, 0.54),
		"core_color": Color(0.08, 0.24, 0.18),
		"bolt_scale": Vector3(1.16, 1.16, 1.40),
		"ring_scale": 1.55,
		"is_beam": false,
		"speed": 64.0,
		"charge_efk": "spatial_distort",
		"shoot_efk": "ring_small",
		"shoot_efk2": "spatial_distort",
		"trail_efk": "spatial_distort",
		"affect_efk": "spatial_distort",
		"blast_efk": "fireworks",
		"blast_efk2": "spatial_distort",
		"ult_efk": "fire_ult",
		"affect_dur": 2.0
	},
	"iron_man": {
		"archetype": "plasma_beam",
		"label": "STARK PLASMA BEAM",
		"color": Color(0.22, 0.92, 1.0),
		"core_color": Color(1.0, 1.0, 1.0),
		"bolt_scale": Vector3(0.56, 0.56, 3.20),
		"ring_scale": 0.95,
		"is_beam": true,
		"speed": 84.0,
		"charge_efk": "trigger_laser",
		"shoot_efk": "unibeam",
		"shoot_efk2": "trigger_laser",
		"trail_efk": "trigger_laser",
		"affect_efk": "lightning_light",
		"blast_efk": "laser_soft",
		"blast_efk2": "hit_heavy",
		"ult_efk": "lightning_ult",
		"affect_dur": 2.1
	},
	"void_serpent": {
		"archetype": "venom",
		"label": "VENOM BIO-PLASMA",
		"color": Color(0.0, 0.98, 0.82),
		"core_color": Color(0.68, 1.0, 0.42),
		"bolt_scale": Vector3(0.76, 0.76, 2.10),
		"ring_scale": 1.15,
		"is_beam": false,
		"speed": 66.0,
		"charge_efk": "wind_dash",
		"shoot_efk": "laser_venom",
		"shoot_efk2": "",
		"trail_efk": "ribbon_trail",
		"affect_efk": "wind_dash",
		"blast_efk": "wind_ult",
		"blast_efk2": "hit_heavy",
		"ult_efk": "wind_ult",
		"affect_dur": 2.4
	},
	"iron_gorgon": {
		"archetype": "siege",
		"label": "SIEGE REACTOR PLASMA",
		"color": Color(1.0, 0.74, 0.08),
		"core_color": Color(1.0, 0.96, 0.74),
		"bolt_scale": Vector3(1.22, 1.22, 1.90),
		"ring_scale": 1.42,
		"is_beam": true,
		"speed": 62.0,
		"charge_efk": "barrier",
		"shoot_efk": "laser_heavy",
		"shoot_efk2": "lightning_light",
		"trail_efk": "ring_small",
		"affect_efk": "lightning",
		"blast_efk": "lightning_ult",
		"blast_efk2": "ring_big",
		"ult_efk": "lightning_ult",
		"affect_dur": 1.6
	},
	"astral_stalker": {
		"archetype": "phase",
		"label": "ASTRAL PHASE PLASMA",
		"color": Color(0.88, 0.28, 0.96),
		"core_color": Color(1.0, 0.85, 1.0),
		"bolt_scale": Vector3(0.60, 0.60, 2.45),
		"ring_scale": 1.08,
		"is_beam": false,
		"speed": 74.0,
		"charge_efk": "holy",
		"shoot_efk": "slash",
		"shoot_efk2": "ice_shard",
		"trail_efk": "dash",
		"affect_efk": "holy",
		"blast_efk": "turb_sparks",
		"blast_efk2": "holy",
		"ult_efk": "holy",
		"affect_dur": 2.5
	},
	"magma_titan": {
		"archetype": "magma",
		"label": "SOLAR MAGMA PLASMA",
		"color": Color(1.0, 0.35, 0.04),
		"core_color": Color(1.0, 0.92, 0.44),
		"bolt_scale": Vector3(1.32, 1.32, 1.45),
		"ring_scale": 1.36,
		"is_beam": false,
		"speed": 56.0,
		"charge_efk": "fire_proj",
		"shoot_efk": "fire_burst",
		"shoot_efk2": "",
		"trail_efk": "fire_proj",
		"affect_efk": "fire_proj",
		"blast_efk": "fire_ult",
		"blast_efk2": "fireworks",
		"ult_efk": "fire_ult",
		"affect_dur": 2.4
	},
	"frost_mantis": {
		"archetype": "cryo",
		"label": "CRYO-PRISM PLASMA",
		"color": Color(0.24, 0.78, 1.0),
		"core_color": Color(0.90, 0.98, 1.0),
		"bolt_scale": Vector3(0.70, 0.70, 2.25),
		"ring_scale": 1.15,
		"is_beam": false,
		"speed": 68.0,
		"charge_efk": "ice_shard",
		"shoot_efk": "ice",
		"shoot_efk2": "",
		"trail_efk": "ice_shard",
		"affect_efk": "ice_shard",
		"blast_efk": "ice_ult",
		"blast_efk2": "hit_heavy",
		"ult_efk": "ice_ult",
		"affect_dur": 2.2
	},
	"rune_chimera": {
		"archetype": "rune",
		"label": "RUNE CHAOS PLASMA",
		"color": Color(0.98, 0.24, 0.40),
		"core_color": Color(1.0, 0.85, 0.48),
		"bolt_scale": Vector3(1.06, 1.06, 1.95),
		"ring_scale": 1.35,
		"is_beam": false,
		"speed": 64.0,
		"charge_efk": "ring_small",
		"shoot_efk": "homing_laser",
		"shoot_efk2": "fire_proj",
		"trail_efk": "fire_proj",
		"affect_efk": "fire_burst",
		"blast_efk": "fire_ult",
		"blast_efk2": "ring_big",
		"ult_efk": "fire_ult",
		"affect_dur": 2.1
	}
}

static func get_plasma_profile(char_id: String) -> Dictionary:
	return PLASMA_PROFILES.get(char_id, PLASMA_PROFILES["doom"])

func _ready() -> void:
	_build_burst_pool()
	_build_ring_pool()
	_build_beam_pool()
	_build_flash_pool()
	_build_charge_pool()
	_build_trail_pool()
	_build_affect_pool()
	_preload_effekseer()

func _build_burst_pool() -> void:
	var quad := QuadMesh.new()
	quad.size = Vector2(0.32, 0.32)
	var pmat := StandardMaterial3D.new()
	pmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pmat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	pmat.vertex_color_use_as_albedo = true
	pmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	pmat.albedo_texture = _make_glow_tex()
	quad.material = pmat

	for _i in range(MAX_BURSTS):
		var gp := GPUParticles3D.new()
		gp.one_shot = true
		gp.explosiveness = 0.92
		gp.amount = 28
		gp.lifetime = 0.55
		gp.emitting = false
		gp.draw_pass_1 = quad
		var pm := ParticleProcessMaterial.new()
		pm.direction = Vector3(0, 1, 0)
		pm.spread = 180.0
		pm.initial_velocity_min = 4.0
		pm.initial_velocity_max = 15.0
		pm.gravity = Vector3(0, -14.0, 0)
		pm.scale_min = 0.45
		pm.scale_max = 1.65
		pm.color = Color(0.2, 1.0, 0.6)
		gp.process_material = pm
		add_child(gp)
		_bursts.append(gp)

func _build_ring_pool() -> void:
	_ring_mesh = TorusMesh.new()
	_ring_mesh.inner_radius = 0.85
	_ring_mesh.outer_radius = 1.0
	_ring_mesh.rings = 32
	_ring_mesh.ring_segments = 8
	for _i in range(MAX_RINGS):
		var m := MeshInstance3D.new()
		m.mesh = _ring_mesh
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		mat.albedo_color = Color(1, 1, 1, 0.0)
		m.material_override = mat
		m.visible = false
		add_child(m)
		_rings.append({"mesh": m, "mat": mat, "life": 0.0, "max_life": 0.45, "max_scale": 6.0})

# Stage 1 Pool: 3D Gyroscopic Plasma Charge Rings (2 Counter-Spinning Rings + Light, no vision-blocking spheres)
func _build_charge_pool() -> void:
	var gyro_torus := TorusMesh.new()
	gyro_torus.inner_radius = 0.38
	gyro_torus.outer_radius = 0.45
	gyro_torus.rings = 24
	gyro_torus.ring_segments = 8

	for _i in range(MAX_CHARGE_RIGS):
		var root := Node3D.new()
		root.visible = false

		var r1 := MeshInstance3D.new()
		r1.mesh = gyro_torus
		var rmat := StandardMaterial3D.new()
		rmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		rmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		r1.material_override = rmat
		root.add_child(r1)

		var r2 := MeshInstance3D.new()
		r2.mesh = gyro_torus
		r2.rotation.z = PI * 0.5
		r2.material_override = rmat
		root.add_child(r2)

		var light := OmniLight3D.new()
		light.omni_range = 4.6
		light.light_energy = 1.8
		root.add_child(light)

		add_child(root)
		_charge_pool.append({
			"in_use": false,
			"root": root,
			"rmat": rmat,
			"r1": r1,
			"r2": r2,
			"light": light,
			"efk_accum": 0.0
		})

# Stage 3 Pool: 1-Draw-Call Instanced 3D Tapered Plasma Wake Trail Segments
func _build_trail_pool() -> void:
	var mmi := MultiMeshInstance3D.new()
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_trail_mm = MultiMesh.new()
	_trail_mm.transform_format = MultiMesh.TRANSFORM_3D
	_trail_mm.use_colors = true
	_trail_mm.instance_count = MAX_TRAIL_SEGMENTS

	var wake_cone := CylinderMesh.new()
	wake_cone.top_radius = 0.03
	wake_cone.bottom_radius = 0.26
	wake_cone.height = 1.15
	wake_cone.radial_segments = 8
	var tmat := StandardMaterial3D.new()
	tmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	tmat.vertex_color_use_as_albedo = true
	tmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	tmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	tmat.cull_mode = BaseMaterial3D.CULL_DISABLED
	wake_cone.material = tmat
	_trail_mm.mesh = wake_cone
	mmi.multimesh = _trail_mm
	add_child(mmi)

	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
	for i in range(MAX_TRAIL_SEGMENTS):
		_trail_mm.set_instance_transform(i, hidden)
		_trail_mm.set_instance_color(i, Color(0, 0, 0, 0))
		_trail_slots.append({
			"active": false,
			"pos": Vector3.ZERO,
			"basis": Basis.IDENTITY,
			"width": 0.4,
			"length": 1.2,
			"color": Color.WHITE,
			"life": 0.0,
			"max_life": 0.24
		})

# Stage 4 Pool: 3D Orbiting Elemental Affect Status Shroud wrapped around afflicted victims
func _build_affect_pool() -> void:
	var torus := TorusMesh.new()
	torus.inner_radius = 0.68
	torus.outer_radius = 0.78
	torus.rings = 24
	torus.ring_segments = 6

	for _i in range(MAX_AFFECT_RIGS):
		var root := Node3D.new()
		root.visible = false
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD

		var r1 := MeshInstance3D.new()
		r1.mesh = torus
		r1.rotation.x = 0.42
		r1.material_override = mat
		root.add_child(r1)

		var r2 := MeshInstance3D.new()
		r2.mesh = torus
		r2.rotation.z = -0.48
		r2.scale = Vector3.ONE * 0.86
		r2.material_override = mat
		root.add_child(r2)

		add_child(root)
		_affect_pool.append({"in_use": false, "root": root, "r1": r1, "r2": r2, "mat": mat})

func _make_glow_tex() -> ImageTexture:
	var size := 64
	var img := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var half := float(size) * 0.5
	for y in range(size):
		for x in range(size):
			var d := Vector2(float(x) - half + 0.5, float(y) - half + 0.5).length() / half
			var a := pow(clampf(1.0 - d, 0.0, 1.0), 2.2)
			img.set_pixel(x, y, Color(1.0, 1.0, 1.0, a))
	return ImageTexture.create_from_image(img)

func burst(pos: Vector3, col: Color, big := false) -> void:
	if _bursts.is_empty(): return
	var gp := _bursts[_burst_cursor]
	_burst_cursor = (_burst_cursor + 1) % MAX_BURSTS
	gp.global_position = pos
	var pm := gp.process_material as ParticleProcessMaterial
	pm.color = col * 1.4
	pm.initial_velocity_min = 6.0 if big else 3.5
	pm.initial_velocity_max = 22.0 if big else 13.0
	pm.scale_max = 2.4 if big else 1.4
	gp.restart()
	gp.emitting = true

func shockwave(pos: Vector3, col: Color, radius := 7.0, dur := 0.48) -> void:
	if _rings.is_empty(): return
	var r := _rings[_ring_cursor]
	_ring_cursor = (_ring_cursor + 1) % MAX_RINGS
	var m: MeshInstance3D = r["mesh"]
	var mat: StandardMaterial3D = r["mat"]
	m.global_position = Vector3(pos.x, maxf(0.10, pos.y), pos.z)
	m.scale = Vector3(0.4, 0.4, 0.4)
	mat.albedo_color = Color(col.r * 1.5, col.g * 1.5, col.b * 1.5, 0.9)
	m.visible = true
	r["life"] = dur
	r["max_life"] = dur
	r["max_scale"] = radius

func _build_beam_pool() -> void:
	var core_cyl := CylinderMesh.new()
	core_cyl.top_radius = 0.20
	core_cyl.bottom_radius = 0.26
	core_cyl.height = 1.0
	core_cyl.radial_segments = 12
	var outer_cyl := CylinderMesh.new()
	outer_cyl.top_radius = 0.52
	outer_cyl.bottom_radius = 0.68
	outer_cyl.height = 1.0
	outer_cyl.radial_segments = 14
	for _i in range(MAX_BEAMS):
		var root := Node3D.new()
		var core := MeshInstance3D.new()
		core.mesh = core_cyl
		core.rotation.x = PI * 0.5
		core.position.z = -0.5
		var cmat := StandardMaterial3D.new()
		cmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		cmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		cmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		cmat.albedo_color = Color(1, 1, 1, 0.95)
		core.material_override = cmat
		var outer := MeshInstance3D.new()
		outer.mesh = outer_cyl
		outer.rotation.x = PI * 0.5
		outer.position.z = -0.5
		var omat := StandardMaterial3D.new()
		omat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		omat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		omat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		omat.albedo_color = Color(0.2, 0.9, 1.0, 0.55)
		outer.material_override = omat
		root.add_child(core)
		root.add_child(outer)
		root.visible = false
		add_child(root)
		_beams.append({"root": root, "cmat": cmat, "omat": omat, "life": 0.0, "max_life": 0.35, "length": 16.0, "width": 1.0})

func _build_flash_pool() -> void:
	var cone := CylinderMesh.new()
	cone.top_radius = 0.04
	cone.bottom_radius = 0.42
	cone.height = 1.15
	cone.radial_segments = 10
	for _i in range(MAX_FLASHES):
		var m := MeshInstance3D.new()
		m.mesh = cone
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		mat.albedo_color = Color(1, 1, 1, 0.0)
		m.material_override = mat
		m.visible = false
		add_child(m)
		_flashes.append({"mesh": m, "mat": mat, "life": 0.0, "max_life": 0.16, "scale": 1.0})

func _preload_effekseer() -> void:
	if not ClassDB.class_exists("EffekseerEmitter3D"):
		return
	for k in EFK_EFFECT_MAP:
		var p: String = EFK_EFFECT_MAP[k]
		if ResourceLoader.exists(p):
			var res := load(p)
			if res != null:
				_efk_effects[k] = res
	for _i in range(MAX_EFK_EMITTERS):
		var em := ClassDB.instantiate("EffekseerEmitter3D") as Node3D
		if em == null:
			break
		em.set("autoplay", false)
		em.set("loop", false)
		add_child(em)
		_efk_emitters.append(em)

# ---------- 5-Stage Plasma Lifecycle Public API ----------

# STAGE 1: CHARGE — Updates or attaches a 3D Gyroscopic Plasma Charge Core + periodic Effekseer charge vortex
func update_plasma_charge(owner_key: int, pos: Vector3, dir: Vector3, level: float, profile: Dictionary, is_heavy: bool, dt: float) -> void:
	var rig: Dictionary = _charge_rigs.get(owner_key, {})
	if rig.is_empty():
		for slot in _charge_pool:
			if not bool(slot["in_use"]):
				slot["in_use"] = true
				slot["efk_accum"] = 0.25
				rig = slot
				_charge_rigs[owner_key] = rig
				break
	if rig.is_empty():
		return

	var col: Color = profile["color"]
	var root: Node3D = rig["root"]
	root.visible = true
	root.global_position = pos
	var d := dir.normalized()
	if d.length_squared() > 0.01:
		var up := Vector3.UP if absf(d.dot(Vector3.UP)) < 0.96 else Vector3.RIGHT
		root.look_at(pos + d, up)

	var pulse := 1.0 + sin(Time.get_ticks_msec() * 0.028) * (0.08 + level * 0.12)
	var sc := (0.48 + level * (1.35 if is_heavy else 0.95)) * pulse
	root.scale = Vector3.ONE * sc

	(rig["rmat"] as StandardMaterial3D).albedo_color = Color(col.r * 1.8, col.g * 1.8, col.b * 1.8, 0.88)

	var spin_spd := 4.5 + level * 16.0
	(rig["r1"] as Node3D).rotate_x(dt * spin_spd)
	(rig["r1"] as Node3D).rotate_y(dt * spin_spd * 0.7)
	(rig["r2"] as Node3D).rotate_y(-dt * spin_spd * 1.15)
	(rig["r2"] as Node3D).rotate_z(dt * spin_spd * 0.65)

	var light: OmniLight3D = rig["light"]
	light.light_color = col
	light.light_energy = 1.2 + level * 4.2

	rig["efk_accum"] = float(rig["efk_accum"]) + dt
	if float(rig["efk_accum"]) >= 0.24:
		rig["efk_accum"] = 0.0
		var cek := String(profile.get("charge_efk", ""))
		if cek != "":
			play_effekseer(cek, pos, d, 0.32 + level * 0.38, col, 1.35)

func stop_plasma_charge(owner_key: int) -> void:
	if not _charge_rigs.has(owner_key):
		return
	var rig: Dictionary = _charge_rigs[owner_key]
	(rig["root"] as Node3D).visible = false
	rig["in_use"] = false
	_charge_rigs.erase(owner_key)

# STAGE 2: SHOOT — Muzzle plasma discharge + Collimated 3D Plasma Beam (for Iron Man / Siege / Overcharge) + Effekseer muzzle burst
func play_plasma_shoot(muzzle: Vector3, dir: Vector3, profile: Dictionary, charge_level := 0.0, is_heavy := false, beam_length := 22.0) -> void:
	var col: Color = profile["color"]
	var flash_sc := (1.28 if is_heavy else 0.82) + charge_level * 0.65
	muzzle_flash(muzzle, dir, col, flash_sc)

	var sek := String(profile.get("shoot_efk", ""))
	if sek != "":
		play_effekseer(sek, muzzle, dir, (0.68 if is_heavy else 0.46) + charge_level * 0.35, col, 1.15)
	var sek2 := String(profile.get("shoot_efk2", ""))
	if sek2 != "" and (is_heavy or charge_level >= 0.25 or profile["archetype"] == "spatial"):
		play_effekseer(sek2, muzzle + dir * 0.35, dir, 0.48 + charge_level * 0.32, col, 1.2)

	if bool(profile.get("is_beam", false)) or (is_heavy and charge_level >= 0.65):
		var b_w := (0.95 if is_heavy else 0.52) + charge_level * 0.60
		var b_dur := (0.44 if is_heavy else 0.22) + charge_level * 0.16
		beam(muzzle, dir, clampf(beam_length, 4.0, 56.0), col, b_w, b_dur)

# STAGE 3: TRAIL — Zero-allocation instanced 3D Tapered Plasma Wake Segment + throttled Effekseer trail
func spawn_plasma_trail(pos: Vector3, dir: Vector3, radius: float, profile: Dictionary, emit_efk := false) -> void:
	var idx := _trail_cursor
	_trail_cursor = (_trail_cursor + 1) % MAX_TRAIL_SEGMENTS
	var s: Dictionary = _trail_slots[idx]
	if not bool(s["active"]):
		_active_trails += 1
	s["active"] = true
	var d := dir.normalized()
	if d.length_squared() < 0.001:
		d = Vector3.FORWARD
	var up := Vector3.UP if absf(d.dot(Vector3.UP)) < 0.96 else Vector3.RIGHT
	# Align cylinder height (+Y) backward along -d so tapered tip trails behind the bolt!
	var look_b := Basis.looking_at(d, up) * Basis(Vector3.RIGHT, PI * 0.5)
	var col: Color = profile["color"]
	var seg_len := clampf(radius * 3.4, 0.95, 3.2)
	s["pos"] = pos - d * (seg_len * 0.48)
	s["basis"] = look_b
	s["width"] = clampf(radius * 1.35, 0.32, 1.45)
	s["length"] = seg_len
	s["color"] = Color(col.r * 1.55, col.g * 1.55, col.b * 1.55, 0.85)
	s["life"] = 0.22
	s["max_life"] = 0.22

	if emit_efk:
		var tek := String(profile.get("trail_efk", ""))
		if tek != "":
			play_effekseer(tek, pos, d, clampf(radius * 0.82, 0.26, 0.62), col, 1.45)

# STAGE 4: AFFECT — Orbiting 3D Elemental Status Shroud + periodic Effekseer body ticks on afflicted victim
func update_plasma_affect(owner_key: int, pos: Vector3, profile: Dictionary, intensity: float, dt: float, emit_efk := false) -> void:
	var rig: Dictionary = _affect_rigs.get(owner_key, {})
	if rig.is_empty():
		for slot in _affect_pool:
			if not bool(slot["in_use"]):
				slot["in_use"] = true
				rig = slot
				_affect_rigs[owner_key] = rig
				break
	if rig.is_empty():
		return

	var col: Color = profile["color"]
	var root: Node3D = rig["root"]
	root.visible = true
	root.global_position = pos + Vector3(0.0, 1.25, 0.0)
	var pulse := 0.92 + sin(Time.get_ticks_msec() * 0.022) * 0.10
	root.scale = Vector3.ONE * pulse
	(rig["r1"] as Node3D).rotate_y(dt * 5.2)
	(rig["r2"] as Node3D).rotate_y(-dt * 6.4)
	(rig["r2"] as Node3D).rotate_x(dt * 3.1)
	(rig["mat"] as StandardMaterial3D).albedo_color = Color(col.r * 1.6, col.g * 1.6, col.b * 1.6, clampf(intensity * 0.78, 0.15, 0.82))

	if emit_efk:
		var aek := String(profile.get("affect_efk", ""))
		if aek != "":
			play_effekseer(aek, pos + Vector3(0.0, 1.25, 0.0), Vector3.FORWARD, 0.46, col, 1.25)

func stop_plasma_affect(owner_key: int) -> void:
	if not _affect_rigs.has(owner_key):
		return
	var rig: Dictionary = _affect_rigs[owner_key]
	(rig["root"] as Node3D).visible = false
	rig["in_use"] = false
	_affect_rigs.erase(owner_key)

# STAGE 5: BLAST — Dual Shockwaves + Particle Burst + Effekseer Impact Explosion (no vision-blocking spheres)
func play_plasma_blast(pos: Vector3, dir: Vector3, profile: Dictionary, splash_radius: float, is_heavy: bool, charge_level := 0.0) -> void:
	var col: Color = profile["color"]
	var dome_r := clampf(maxf(1.45, splash_radius * 0.55) + (0.9 if is_heavy else 0.0) + charge_level * 1.1, 1.35, 6.8)

	shockwave(pos, col, maxf(2.6, splash_radius if splash_radius > 0.0 else dome_r * 1.5), 0.42 if is_heavy else 0.28)
	if is_heavy or splash_radius > 0.0 or charge_level >= 0.5:
		shockwave(pos + Vector3(0, 0.15, 0), profile["core_color"], maxf(1.8, dome_r * 1.1), 0.26)
	burst(pos, col, is_heavy or splash_radius > 0.0)

	var bek := String(profile.get("blast_efk", "hit_heavy"))
	var b_sc := (0.78 if (is_heavy or splash_radius > 0.0) else 0.48) + charge_level * 0.35
	play_effekseer(bek, pos, -dir if dir.length_squared() > 0.01 else Vector3.FORWARD, b_sc, col, 1.1)
	var bek2 := String(profile.get("blast_efk2", ""))
	if bek2 != "" and (is_heavy or splash_radius > 0.0 or charge_level >= 0.35):
		play_effekseer(bek2, pos, Vector3.UP, b_sc * 0.82, col, 1.15)

func beam(origin: Vector3, dir: Vector3, length := 18.0, col := Color(0.22, 0.91, 1.0), width := 1.0, dur := 0.42) -> void:
	if _beams.is_empty(): return
	var b := _beams[_beam_cursor]
	_beam_cursor = (_beam_cursor + 1) % MAX_BEAMS
	var root: Node3D = b["root"]
	var d := dir.normalized()
	if d.length_squared() < 0.001: d = Vector3.FORWARD
	root.global_position = origin
	var up := Vector3.UP if absf(d.dot(Vector3.UP)) < 0.96 else Vector3.RIGHT
	root.look_at(origin + d, up)
	root.scale = Vector3(width, width, length)
	(b["cmat"] as StandardMaterial3D).albedo_color = Color(1.0, 1.0, 1.0, 0.96)
	(b["omat"] as StandardMaterial3D).albedo_color = Color(col.r * 1.4, col.g * 1.4, col.b * 1.4, 0.62)
	root.visible = true
	b["life"] = dur
	b["max_life"] = dur
	b["length"] = length
	b["width"] = width

func muzzle_flash(origin: Vector3, dir: Vector3, col := Color(1, 1, 1), scale_val := 1.0) -> void:
	if _flashes.is_empty(): return
	var f := _flashes[_flash_cursor]
	_flash_cursor = (_flash_cursor + 1) % MAX_FLASHES
	var m: MeshInstance3D = f["mesh"]
	var d := dir.normalized()
	if d.length_squared() < 0.001: d = Vector3.FORWARD
	m.global_position = origin + d * (0.45 * scale_val)
	var up := Vector3.UP if absf(d.dot(Vector3.UP)) < 0.96 else Vector3.RIGHT
	m.look_at(m.global_position + d, up)
	m.rotate_object_local(Vector3.RIGHT, -PI * 0.5)
	m.scale = Vector3.ONE * scale_val
	(f["mat"] as StandardMaterial3D).albedo_color = Color(col.r * 1.6, col.g * 1.6, col.b * 1.6, 0.92)
	m.visible = true
	f["life"] = 0.16
	f["max_life"] = 0.16
	f["scale"] = scale_val

func play_effekseer(effect_key: String, pos: Vector3, dir := Vector3.FORWARD, scale_val := 1.0, col := Color.WHITE, spd := 1.0) -> void:
	if _efk_emitters.is_empty() or not _efk_effects.has(effect_key):
		return
	var em: Node3D = _efk_emitters[_efk_cursor]
	_efk_cursor = (_efk_cursor + 1) % _efk_emitters.size()
	if not is_instance_valid(em):
		return
	if em.has_method("is_playing") and em.call("is_playing"):
		em.call("stop")
	em.set("effect", _efk_effects[effect_key])
	em.set("autoplay", false)
	em.set("loop", false)
	em.global_position = pos
	em.scale = Vector3.ONE * scale_val
	var d := dir.normalized()
	if d.length_squared() > 0.01:
		var up := Vector3.UP if absf(d.dot(Vector3.UP)) < 0.96 else Vector3.RIGHT
		em.look_at(pos + d, up)
	if "speed" in em:
		em.set("speed", spd)
	if "color" in em:
		em.set("color", col)
	if em.has_method("play"):
		em.call("play")

func play_hit_reaction_fx(element: String, pos: Vector3, dir := Vector3.FORWARD, col := Color.WHITE, heavy := false, blocked := false) -> void:
	if blocked:
		play_effekseer("barrier", pos, dir, 0.58, col, 1.35)
		shockwave(pos, col, 2.4, 0.24)
		burst(pos, col, false)
		return
	match element:
		"magma", "fire", "rune":
			play_effekseer("fire_burst" if heavy else "fire_proj", pos, dir, 0.72 if heavy else 0.48, col)
		"cryo", "ice":
			play_effekseer("ice" if heavy else "ice_shard", pos, dir, 0.72 if heavy else 0.48, col)
		"lightning", "plasma_beam", "unibeam", "siege":
			play_effekseer("lightning" if heavy else "lightning_light", pos, dir, 0.72 if heavy else 0.48, col)
		"spatial":
			play_effekseer("spatial_distort", pos, dir, 0.75 if heavy else 0.52, col)
			play_effekseer("ring_small", pos, dir, 0.58, col)
		"venom":
			play_effekseer("wind_ult" if heavy else "wind_dash", pos, dir, 0.68 if heavy else 0.48, col)
		"phase", "holy":
			play_effekseer("holy" if heavy else "hit", pos, dir, 0.68 if heavy else 0.46, col)
		"slash":
			play_effekseer("hit_heavy", pos, dir, 0.68 if heavy else 0.48, col)
			play_effekseer("slash", pos, dir, 0.55, col)
		_:
			play_effekseer("hit_heavy" if heavy else "hit", pos, dir, 0.72 if heavy else 0.48, col)
	if heavy:
		shockwave(pos, col, 3.6, 0.28)
	burst(pos, col, heavy)

func footstep_dust(pos: Vector3, col := Color(0.55, 0.65, 0.78)) -> void:
	if _bursts.is_empty(): return
	var gp := _bursts[_burst_cursor]
	_burst_cursor = (_burst_cursor + 1) % MAX_BURSTS
	gp.global_position = pos + Vector3(0, 0.12, 0)
	var pm := gp.process_material as ParticleProcessMaterial
	pm.color = Color(col.r, col.g, col.b, 0.55)
	pm.initial_velocity_min = 1.2
	pm.initial_velocity_max = 3.2
	pm.scale_max = 0.75
	gp.restart()
	gp.emitting = true

func clear_all_transient() -> void:
	for k in _charge_rigs.keys():
		var r: Dictionary = _charge_rigs[k]
		(r["root"] as Node3D).visible = false
		r["in_use"] = false
	_charge_rigs.clear()
	for k in _affect_rigs.keys():
		var r: Dictionary = _affect_rigs[k]
		(r["root"] as Node3D).visible = false
		r["in_use"] = false
	_affect_rigs.clear()
	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
	for i in range(MAX_TRAIL_SEGMENTS):
		_trail_slots[i]["active"] = false
		_trail_mm.set_instance_transform(i, hidden)
	_active_trails = 0

func _process(delta: float) -> void:
	for r in _rings:
		if r["life"] <= 0.0: continue
		r["life"] = maxf(0.0, r["life"] - delta)
		var m: MeshInstance3D = r["mesh"]
		if r["life"] <= 0.0:
			m.visible = false
			continue
		var t: float = 1.0 - (r["life"] / r["max_life"])
		var ease := 1.0 - pow(1.0 - t, 3.0)
		var s: float = lerpf(0.5, r["max_scale"], ease)
		m.scale = Vector3(s, 0.35, s)
		var mat: StandardMaterial3D = r["mat"]
		var c := mat.albedo_color
		mat.albedo_color = Color(c.r, c.g, c.b, (1.0 - t) * 0.85)

	for b in _beams:
		if b["life"] <= 0.0: continue
		b["life"] = maxf(0.0, b["life"] - delta)
		var root: Node3D = b["root"]
		if b["life"] <= 0.0:
			root.visible = false
			continue
		var bt: float = 1.0 - (b["life"] / b["max_life"])
		var w := float(b["width"]) * (1.28 if bt < 0.18 else maxf(0.06, 1.28 * (1.0 - (bt - 0.18) / 0.82)))
		root.scale = Vector3(w, w, float(b["length"]))
		var cc := (b["cmat"] as StandardMaterial3D).albedo_color
		var oc := (b["omat"] as StandardMaterial3D).albedo_color
		(b["cmat"] as StandardMaterial3D).albedo_color = Color(cc.r, cc.g, cc.b, (1.0 - bt) * 0.96)
		(b["omat"] as StandardMaterial3D).albedo_color = Color(oc.r, oc.g, oc.b, (1.0 - bt) * 0.65)

	for f in _flashes:
		if f["life"] <= 0.0: continue
		f["life"] = maxf(0.0, f["life"] - delta)
		var fm: MeshInstance3D = f["mesh"]
		if f["life"] <= 0.0:
			fm.visible = false
			continue
		var ft: float = 1.0 - (f["life"] / f["max_life"])
		fm.scale = Vector3.ONE * float(f["scale"]) * (0.7 + ft * 0.9)
		var fc := (f["mat"] as StandardMaterial3D).albedo_color
		(f["mat"] as StandardMaterial3D).albedo_color = Color(fc.r, fc.g, fc.b, (1.0 - ft) * 0.9)

	if _active_trails > 0:
		var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
		for i in range(MAX_TRAIL_SEGMENTS):
			var ts: Dictionary = _trail_slots[i]
			if not bool(ts["active"]):
				continue
			ts["life"] = float(ts["life"]) - delta
			if float(ts["life"]) <= 0.0:
				ts["active"] = false
				_active_trails = maxi(0, _active_trails - 1)
				_trail_mm.set_instance_transform(i, hidden)
				continue
			var r := clampf(float(ts["life"]) / float(ts["max_life"]), 0.0, 1.0)
			var w := float(ts["width"]) * (0.35 + 0.65 * r)
			var l := float(ts["length"]) * (0.55 + 0.45 * r)
			var b: Basis = (ts["basis"] as Basis).scaled_local(Vector3(w, l, w))
			_trail_mm.set_instance_transform(i, Transform3D(b, ts["pos"]))
			var tc: Color = ts["color"]
			_trail_mm.set_instance_color(i, Color(tc.r, tc.g, tc.b, tc.a * r * r))
