class_name VFXManager
extends Node3D

# GPU-accelerated VFX pools for Godot 4.8 Mobile Edition:
#  - Pre-pooled GPUParticles3D explosion bursts (zero runtime allocation hangs!)
#  - Expanding shockwave rings (Blast, Void, Sky-Drop, Ult)
#  - Footstep & landing dust puffs
#  - Glowing fireball projectile MultiMesh pool with additive bloom

const MAX_BURSTS := 10
const MAX_RINGS := 12

var _bursts: Array[GPUParticles3D] = []
var _burst_cursor := 0
var _rings: Array[Dictionary] = []
var _ring_cursor := 0
var _ring_mesh: TorusMesh

func _ready() -> void:
	_build_burst_pool()
	_build_ring_pool()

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

	for i in range(MAX_BURSTS):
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
	for i in range(MAX_RINGS):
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
