class_name PBRLibrary
extends RefCounted

# Exact GDScript port of src/pbr.js for Godot 4.8 Mobile Edition.
# Procedurally generates tileable albedo, Sobel tangent-space normal, roughness,
# metallic, and AO maps for the Citadel arena, Doctor Doom, and Empress Reign.

var _tex_cache: Dictionary = {}
var _rng := RandomNumberGenerator.new()

func _init() -> void:
	_rng.seed = 42069

func _get_cached(key: String, factory: Callable) -> Dictionary:
	if not _tex_cache.has(key):
		_tex_cache[key] = factory.call()
	return _tex_cache[key]

func _height_to_normal(height_img: Image, strength: float) -> ImageTexture:
	var w := height_img.get_width()
	var h := height_img.get_height()
	var out := Image.create(w, h, false, Image.FORMAT_RGBA8)
	for y in range(h):
		var ym := (y - 1 + h) % h
		var yp := (y + 1) % h
		for x in range(w):
			var xm := (x - 1 + w) % w
			var xp := (x + 1) % w
			var tl := height_img.get_pixel(xm, ym).r
			var t  := height_img.get_pixel(x,  ym).r
			var tr := height_img.get_pixel(xp, ym).r
			var l  := height_img.get_pixel(xm, y).r
			var r  := height_img.get_pixel(xp, y).r
			var bl := height_img.get_pixel(xm, yp).r
			var b  := height_img.get_pixel(x,  yp).r
			var br := height_img.get_pixel(xp, yp).r
			var dx := (tr + 2.0 * r + br) - (tl + 2.0 * l + bl)
			var dy := (bl + 2.0 * b + br) - (tl + 2.0 * t + tr)
			var n := Vector3(-dx * strength, -dy * strength, 1.0).normalized()
			out.set_pixel(x, y, Color(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5, 1.0))
	out.generate_mipmaps()
	return ImageTexture.create_from_image(out)

func _finalize_tex(img: Image) -> ImageTexture:
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _blend_rect(img: Image, x0: int, y0: int, rw: int, rh: int, col: Color, alpha: float) -> void:
	var w := img.get_width()
	var h := img.get_height()
	var inv := 1.0 - alpha
	for yy in range(maxi(0, y0), mini(h, y0 + rh)):
		for xx in range(maxi(0, x0), mini(w, x0 + rw)):
			var p := img.get_pixel(xx, yy)
			img.set_pixel(xx, yy, Color(p.r * inv + col.r * alpha, p.g * inv + col.g * alpha, p.b * inv + col.b * alpha, 1.0))

func _draw_circle_soft(img: Image, cx: int, cy: int, rad: int, col: Color, alpha: float) -> void:
	var w := img.get_width()
	var h := img.get_height()
	var r2 := rad * rad
	var inv := 1.0 - alpha
	for dy in range(-rad, rad + 1):
		var yy := (cy + dy + h) % h
		for dx in range(-rad, rad + 1):
			if dx * dx + dy * dy <= r2:
				var xx := (cx + dx + w) % w
				var p := img.get_pixel(xx, yy)
				img.set_pixel(xx, yy, Color(p.r * inv + col.r * alpha, p.g * inv + col.g * alpha, p.b * inv + col.b * alpha, 1.0))

func _draw_ring(img: Image, cx: float, cy: float, r_in: float, r_out: float, col: Color) -> void:
	var w := img.get_width()
	var h := img.get_height()
	var r_in2 := r_in * r_in
	var r_out2 := r_out * r_out
	var ri := int(ceil(r_out))
	for dy in range(-ri, ri + 1):
		var yy := posmod(int(round(cy)) + dy, h)
		for dx in range(-ri, ri + 1):
			var d2 := float(dx * dx + dy * dy)
			if d2 >= r_in2 and d2 <= r_out2:
				var xx := posmod(int(round(cx)) + dx, w)
				img.set_pixel(xx, yy, col)

# ---------- Procedural PBR Texture Sets ----------

func create_stone_pbr(base_col := Color(0.13, 0.16, 0.22), mortar_col := Color(0.05, 0.06, 0.09)) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col)
	h.fill(Color(0.80, 0.80, 0.80))
	r.fill(Color(0.54, 0.54, 0.54))
	o.fill(Color(0.96, 0.96, 0.96))

	var tiles := 4
	var step := size / tiles
	for ty in range(tiles):
		for tx in range(tiles):
			var shift := _rng.randf_range(-0.04, 0.04)
			var tcol := Color(clampf(base_col.r + shift, 0.0, 1.0), clampf(base_col.g + shift, 0.0, 1.0), clampf(base_col.b + shift, 0.0, 1.0))
			a.fill_rect(Rect2i(tx * step + 4, ty * step + 4, step - 8, step - 8), tcol)
			var hv := _rng.randf_range(0.74, 0.90)
			h.fill_rect(Rect2i(tx * step + 4, ty * step + 4, step - 8, step - 8), Color(hv, hv, hv))
			var rv := _rng.randf_range(0.84, 0.96)
			r.fill_rect(Rect2i(tx * step + 4, ty * step + 4, step - 8, step - 8), Color(rv, rv, rv))

	for _i in range(1800):
		var x := _rng.randi_range(0, size - 3)
		var y := _rng.randi_range(0, size - 3)
		var s := 3 if _rng.randf() > 0.8 else 2
		var bright := _rng.randf() > 0.5
		_blend_rect(a, x, y, s, s, Color.WHITE if bright else Color.BLACK, 0.045 if bright else 0.08)
		_blend_rect(h, x, y, s, s, Color.WHITE if bright else Color.BLACK, 0.14 if bright else 0.18)
		_blend_rect(r, x, y, s, s, Color(0.35, 0.35, 0.35) if bright else Color(0.86, 0.86, 0.86), 0.18)

	for i in range(tiles + 1):
		var pos := clampi(i * step, 0, size - 1)
		_blend_rect(o, pos - 5, 0, 10, size, Color(0.28, 0.28, 0.28), 0.55)
		_blend_rect(o, 0, pos - 5, size, 10, Color(0.28, 0.28, 0.28), 0.55)
		a.fill_rect(Rect2i(maxi(0, pos - 2), 0, mini(5, size - maxi(0, pos - 2)), size), mortar_col)
		a.fill_rect(Rect2i(0, maxi(0, pos - 2), size, mini(5, size - maxi(0, pos - 2))), mortar_col)
		h.fill_rect(Rect2i(maxi(0, pos - 3), 0, mini(7, size - maxi(0, pos - 3)), size), Color(0.12, 0.12, 0.12))
		h.fill_rect(Rect2i(0, maxi(0, pos - 3), size, mini(7, size - maxi(0, pos - 3))), Color(0.12, 0.12, 0.12))
		r.fill_rect(Rect2i(maxi(0, pos - 3), 0, mini(7, size - maxi(0, pos - 3)), size), Color(0.95, 0.95, 0.95))
		r.fill_rect(Rect2i(0, maxi(0, pos - 3), size, mini(7, size - maxi(0, pos - 3))), Color(0.95, 0.95, 0.95))

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.8),
		"roughness": _finalize_tex(r),
		"ao": _finalize_tex(o)
	}

func create_metal_pbr(base_col := Color(0.34, 0.37, 0.42)) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var m := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col)
	h.fill(Color(0.62, 0.62, 0.62))
	r.fill(Color(0.30, 0.30, 0.30))
	m.fill(Color(0.92, 0.92, 0.92))

	# Horizontal brushed metal grain
	for _i in range(1300):
		var x := _rng.randi_range(0, size - 1)
		var y := _rng.randi_range(0, size - 1)
		var ln := _rng.randi_range(18, 56)
		var bright := _rng.randf() > 0.5
		_blend_rect(a, x, y, ln, 1, Color.WHITE if bright else Color.BLACK, 0.055 if bright else 0.065)
		_blend_rect(h, x, y, ln, 1, Color.WHITE if bright else Color.BLACK, 0.16)
		_blend_rect(r, x, y, ln, 1, Color(0.18, 0.18, 0.18) if bright else Color(0.53, 0.53, 0.53), 0.24)

	# Panel seam border
	_blend_rect(a, 0, 0, size, 3, Color.BLACK, 0.45)
	_blend_rect(a, 0, size - 3, size, 3, Color.BLACK, 0.45)
	_blend_rect(a, 0, 0, 3, size, Color.BLACK, 0.45)
	_blend_rect(a, size - 3, 0, 3, size, Color.BLACK, 0.45)
	h.fill_rect(Rect2i(0, 0, size, 3), Color(0.22, 0.22, 0.22))
	h.fill_rect(Rect2i(0, size - 3, size, 3), Color(0.22, 0.22, 0.22))
	h.fill_rect(Rect2i(0, 0, 3, size), Color(0.22, 0.22, 0.22))
	h.fill_rect(Rect2i(size - 3, 0, 3, size), Color(0.22, 0.22, 0.22))

	# Rivets
	for rv in [Vector2i(16, 16), Vector2i(size - 16, 16), Vector2i(16, size - 16), Vector2i(size - 16, size - 16), Vector2i(size / 2, 16), Vector2i(size / 2, size - 16)]:
		_draw_circle_soft(h, rv.x, rv.y, 5, Color(0.96, 0.96, 0.96), 0.9)
		_draw_circle_soft(a, rv.x, rv.y, 4, Color.WHITE, 0.20)
		_draw_circle_soft(r, rv.x, rv.y, 5, Color(0.20, 0.20, 0.20), 0.85)

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.0),
		"roughness": _finalize_tex(r),
		"metallic": _finalize_tex(m)
	}

func create_chainmail_pbr() -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(Color(0.11, 0.13, 0.16))
	h.fill(Color(0.08, 0.08, 0.08))
	r.fill(Color(0.82, 0.82, 0.82))

	var step := 16
	var rows := int(size / (step * 0.72)) + 2
	for row in range(-1, rows):
		for col in range(-1, int(size / step) + 2):
			var cx := float(col * step + (0 if row % 2 == 0 else step / 2))
			var cy := float(row) * (step * 0.72)
			_draw_ring(a, cx, cy, 4.4, 7.6, Color(0.62, 0.66, 0.73))
			_draw_ring(h, cx, cy, 4.2, 7.8, Color(0.92, 0.92, 0.92))
			_draw_ring(r, cx, cy, 4.4, 7.6, Color(0.25, 0.25, 0.25))

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 3.0),
		"roughness": _finalize_tex(r)
	}

func create_woven_fabric_pbr(base_col: Color, accent_col: Color, weave := 6) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col)
	h.fill(Color(0.47, 0.47, 0.47))
	r.fill(Color(0.76, 0.76, 0.76))

	var y := 0
	while y < size:
		var x := 0
		while x < size:
			var over := (((x / weave) + (y / weave)) % 2) == 0
			_blend_rect(a, x, y, weave - 1, weave - 1, accent_col if over else base_col, 0.25 if over else 0.14)
			h.fill_rect(Rect2i(x, y, mini(weave - 1, size - x), mini(weave - 1, size - y)), Color(0.80, 0.80, 0.80) if over else Color(0.33, 0.33, 0.33))
			r.fill_rect(Rect2i(x, y, mini(weave - 1, size - x), mini(weave - 1, size - y)), Color(0.67, 0.67, 0.67) if over else Color(0.88, 0.88, 0.88))
			x += weave
		y += weave

	for _i in range(900):
		var rx := _rng.randi_range(0, size - 2)
		var ry := _rng.randi_range(0, size - 2)
		var bright := _rng.randf() > 0.5
		_blend_rect(a, rx, ry, 2, 2, Color.WHITE if bright else Color.BLACK, 0.035 if bright else 0.055)

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 1.35),
		"roughness": _finalize_tex(r)
	}

func create_leather_pbr(base_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col)
	h.fill(Color(0.55, 0.55, 0.55))
	r.fill(Color(0.56, 0.56, 0.56))

	for _i in range(800):
		var cx := _rng.randi_range(0, size - 1)
		var cy := _rng.randi_range(0, size - 1)
		var rad := _rng.randi_range(2, 5)
		_draw_circle_soft(a, cx, cy, rad, Color.WHITE if _rng.randf() > 0.5 else Color.BLACK, 0.05 if _rng.randf() > 0.5 else 0.08)
		_draw_circle_soft(h, cx, cy, rad, Color(0.86, 0.86, 0.86) if _rng.randf() > 0.4 else Color(0.25, 0.25, 0.25), 0.30)
		_draw_circle_soft(r, cx, cy, rad, Color(0.43, 0.43, 0.43) if _rng.randf() > 0.5 else Color(0.71, 0.71, 0.71), 0.25)

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 1.5),
		"roughness": _finalize_tex(r)
	}

func create_hair_fur_pbr(base_col: Color, hi_col: Color, dense := false) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col)
	h.fill(Color(0.43, 0.43, 0.43))
	r.fill(Color(0.80, 0.80, 0.80) if dense else Color(0.42, 0.42, 0.42))

	var count := 900 if dense else 550
	for _i in range(count):
		var x := _rng.randi_range(0, size - 2)
		var w := 2 if _rng.randf() > 0.5 else 1
		var hi := _rng.randf() > 0.55
		_blend_rect(a, x, 0, w, size, hi_col if hi else Color.BLACK, 0.28 if hi else 0.22)
		h.fill_rect(Rect2i(x, 0, w, size), Color(0.88, 0.88, 0.88) if hi else Color(0.27, 0.27, 0.27))
		r.fill_rect(Rect2i(x, 0, w, size), Color(0.35, 0.35, 0.35) if hi else Color(0.68, 0.68, 0.68))

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 1.8 if dense else 1.15),
		"roughness": _finalize_tex(r)
	}

# ---------- Material Builder (mirrors buildCharacterMaterialByName in src/pbr.js) ----------

func _apply_set(mat: StandardMaterial3D, pbr: Dictionary, uv_scale: Vector3, norm_scale := 1.0) -> void:
	mat.albedo_color = Color.WHITE
	mat.albedo_texture = pbr["albedo"]
	mat.normal_enabled = true
	mat.normal_texture = pbr["normal"]
	mat.normal_scale = norm_scale
	mat.roughness_texture = pbr["roughness"]
	if pbr.has("metallic"):
		mat.metallic_texture = pbr["metallic"]
	if pbr.has("ao"):
		mat.ao_enabled = true
		mat.ao_texture = pbr["ao"]
	mat.uv1_scale = uv_scale
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC

func build_character_material(mat_name: String, char_id: String, is_clone := false) -> StandardMaterial3D:
	var n := mat_name.to_lower()
	var mat := StandardMaterial3D.new()
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	# Shared eye / mouth
	if "sclera" in n:
		mat.albedo_color = Color(0.96, 0.95, 0.93)
		mat.roughness = 0.14
		mat.clearcoat_enabled = true
		mat.clearcoat = 0.9
		return mat
	if "pupil" in n or "lash" in n:
		mat.albedo_color = Color(0.06, 0.07, 0.09)
		mat.roughness = 0.3
		return mat
	if "iris" in n:
		var ec := Color(0.15, 0.85, 0.49) if char_id == "doom" else Color(0.54, 0.31, 1.0)
		mat.albedo_color = ec
		mat.emission_enabled = true
		mat.emission = ec
		mat.emission_energy_multiplier = 1.6
		mat.roughness = 0.10
		mat.clearcoat_enabled = true
		mat.clearcoat = 1.0
		return mat
	if "teeth" in n:
		mat.albedo_color = Color(0.93, 0.91, 0.86)
		mat.roughness = 0.25
		return mat
	if "tongue" in n or "mouthcavity" in n:
		mat.albedo_color = Color(0.43, 0.14, 0.19)
		mat.roughness = 0.55
		return mat

	if char_id == "doom":
		if "mysticflamecore" in n:
			mat.albedo_color = Color(0.78, 1.0, 0.88)
			mat.emission_enabled = true
			mat.emission = Color(0.49, 1.0, 0.72)
			mat.emission_energy_multiplier = 3.2
			mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			return mat
		if "mysticflame" in n:
			mat.albedo_color = Color(0.15, 0.96, 0.52, 0.88)
			mat.emission_enabled = true
			mat.emission = Color(0.09, 0.88, 0.44)
			mat.emission_energy_multiplier = 2.4
			mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			return mat
		if "chainmail" in n:
			var s := _get_cached("chainmail", func(): return create_chainmail_pbr())
			_apply_set(mat, s, Vector3(5, 5, 1), 1.35)
			mat.metallic = 0.92
			mat.roughness = 0.68
		elif "doomsilverdark" in n or "forgediron" in n or "ironcrevice" in n:
			var key := "doomCrevice" if "crevice" in n else "doomDarkIron"
			var col := Color(0.14, 0.16, 0.20) if "crevice" in n else Color(0.34, 0.37, 0.42)
			var s := _get_cached(key, func(): return create_metal_pbr(col))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.15)
			mat.metallic = 0.95
			mat.roughness = 0.82
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.35
			mat.clearcoat_roughness = 0.22
		elif "doomsilver" in n or "silverclasp" in n:
			var s := _get_cached("doomSilver", func(): return create_metal_pbr(Color(0.71, 0.75, 0.81)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.0)
			mat.metallic = 0.96
			mat.roughness = 0.68
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.45
			mat.clearcoat_roughness = 0.16
		elif "doomembossedgreen" in n or "wovenhoodgreen" in n or "doompants" in n:
			var key := "doomHood" if "hood" in n else ("doomPants" if "pants" in n else "doomTunic")
			var base := Color(0.07, 0.23, 0.15) if "pants" in n else Color(0.09, 0.33, 0.20)
			var acc := Color(0.17, 0.54, 0.34) if "hood" in n else Color(0.21, 0.65, 0.39)
			var s := _get_cached(key, func(): return create_woven_fabric_pbr(base, acc, 6))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.1)
			mat.metallic = 0.08
			mat.roughness = 0.92
			mat.rim_enabled = true
			mat.rim = 0.38
			mat.rim_tint = 0.65
		elif "blackleather" in n:
			var s := _get_cached("doomLeather", func(): return create_leather_pbr(Color(0.11, 0.12, 0.14)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1)
			mat.metallic = 0.12
			mat.roughness = 0.84
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.25
		elif "armbandage" in n:
			var s := _get_cached("bandage", func(): return create_woven_fabric_pbr(Color(0.81, 0.78, 0.70), Color(0.62, 0.57, 0.49), 4))
			_apply_set(mat, s, Vector3(4, 4, 1), 1.0)
			mat.roughness = 0.95
		elif "doomskin" in n:
			mat.albedo_color = Color(0.36, 0.28, 0.25) if "shadow" in n else Color(0.56, 0.42, 0.35)
			mat.roughness = 0.62
		else:
			var s := _get_cached("doomSilver", func(): return create_metal_pbr(Color(0.55, 0.60, 0.65)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.0)
			mat.metallic = 0.85
			mat.roughness = 0.72
	else:
		# Empress Reign (Sorceress)
		if "antiquebrass" in n:
			var s := _get_cached("brass", func(): return create_metal_pbr(Color(0.78, 0.63, 0.35)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1)
			mat.metallic = 0.94
			mat.roughness = 0.74
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.4
		elif "rubygem" in n:
			mat.albedo_color = Color(0.90, 0.10, 0.29)
			mat.emission_enabled = true
			mat.emission = Color(0.65, 0.02, 0.16)
			mat.emission_energy_multiplier = 1.6
			mat.roughness = 0.08
			mat.clearcoat_enabled = true
			mat.clearcoat = 1.0
		elif "potionglass" in n:
			mat.albedo_color = Color(0.91, 0.96, 1.0, 0.42)
			mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			mat.roughness = 0.08
			mat.clearcoat_enabled = true
			mat.clearcoat = 1.0
		elif "potionliquid" in n:
			mat.albedo_color = Color(1.0, 0.16, 0.43)
			mat.emission_enabled = true
			mat.emission = Color(0.85, 0.02, 0.30)
			mat.emission_energy_multiplier = 2.2
			mat.roughness = 0.12
		elif "crimsonsmoke" in n or "scarletvein" in n:
			var is_vein := "vein" in n
			mat.albedo_color = Color(0.88, 0.25, 0.98, 0.95 if is_vein else 0.72)
			mat.emission_enabled = true
			mat.emission = Color(1.0, 0.18, 0.53) if is_vein else Color(0.62, 0.16, 1.0)
			mat.emission_energy_multiplier = 2.4
			if not is_vein:
				mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		elif "burgundycloak" in n or "crimsonberet" in n:
			var key := "beret" if "beret" in n else "burgundy"
			var base := Color(0.48, 0.10, 0.20) if "beret" in n else Color(0.37, 0.08, 0.16)
			var s := _get_cached(key, func(): return create_woven_fabric_pbr(base, Color(0.71, 0.23, 0.35), 6))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.1)
			mat.metallic = 0.06
			mat.roughness = 0.88
			mat.rim_enabled = true
			mat.rim = 0.48
			mat.rim_tint = 0.6
		elif "creamwool" in n or "creamknit" in n:
			var key := "creamKnit" if "knit" in n else "creamWool"
			var weave := 4 if "knit" in n else 6
			var s := _get_cached(key, func(): return create_woven_fabric_pbr(Color(0.90, 0.86, 0.78), Color(0.78, 0.72, 0.61), weave))
			_apply_set(mat, s, Vector3(4, 4, 1), 1.0)
			mat.roughness = 0.95
			mat.rim_enabled = true
			mat.rim = 0.28
		elif "embroideredtrim" in n:
			var s := _get_cached("goldTrim", func(): return create_woven_fabric_pbr(Color(0.72, 0.55, 0.23), Color(1.0, 0.89, 0.60), 4))
			_apply_set(mat, s, Vector3(4, 4, 1), 1.2)
			mat.metallic = 0.72
			mat.roughness = 0.52
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.28
		elif "fluffyfur" in n or "furstrands" in n:
			var s := _get_cached("fur", func(): return create_hair_fur_pbr(Color(0.85, 0.81, 0.77), Color(1.0, 0.97, 0.92), true))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.2)
			mat.roughness = 0.98
			mat.rim_enabled = true
			mat.rim = 0.42
		elif "hair" in n:
			var s := _get_cached("hair", func(): return create_hair_fur_pbr(Color(0.11, 0.08, 0.13), Color(0.42, 0.29, 0.48), false))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.1)
			mat.metallic = 0.12
			mat.roughness = 0.65
			mat.rim_enabled = true
			mat.rim = 0.45
			mat.rim_tint = 0.75
		elif "brownsuede" in n or "warmleather" in n or "grimoirecover" in n:
			var base := Color(0.24, 0.12, 0.15) if "grimoire" in n else (Color(0.35, 0.23, 0.16) if "suede" in n else Color(0.29, 0.17, 0.11))
			var key := "grimoire" if "grimoire" in n else ("suede" if "suede" in n else "warmLeather")
			var s := _get_cached(key, func(): return create_leather_pbr(base))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1)
			mat.roughness = 0.88
			if "suede" not in n:
				mat.clearcoat_enabled = true
				mat.clearcoat = 0.22
		elif "oldpages" in n:
			var s := _get_cached("pages", func(): return create_woven_fabric_pbr(Color(0.87, 0.82, 0.68), Color(0.72, 0.64, 0.47), 4))
			_apply_set(mat, s, Vector3(2, 2, 1), 0.9)
			mat.roughness = 0.92
		elif "sheertights" in n:
			mat.albedo_color = Color(0.16, 0.13, 0.19)
			mat.roughness = 0.58
			mat.rim_enabled = true
			mat.rim = 0.35
		elif "humanskin" in n:
			mat.albedo_color = Color(0.90, 0.75, 0.65)
			mat.roughness = 0.54
			mat.rim_enabled = true
			mat.rim = 0.20
		else:
			var s := _get_cached("burgundy", func(): return create_woven_fabric_pbr(Color(0.37, 0.08, 0.16), Color(0.71, 0.23, 0.35), 6))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.0)
			mat.roughness = 0.88

	if is_clone:
		var tint := Color(0.15, 0.96, 0.52) if char_id == "doom" else Color(0.78, 0.48, 1.0)
		mat.albedo_color = mat.albedo_color.lerp(tint, 0.35)
		if not mat.emission_enabled:
			mat.emission_enabled = true
			mat.emission = tint
			mat.emission_energy_multiplier = 0.25

	return mat

func apply_character_pbr(root: Node, char_id: String, is_clone := false) -> int:
	var mat_cache: Dictionary = {}
	return _apply_recursive(root, char_id, is_clone, mat_cache)

func _apply_recursive(node: Node, char_id: String, is_clone: bool, mat_cache: Dictionary) -> int:
	var count := 0
	if node is MeshInstance3D and node.mesh != null:
		var mesh: Mesh = node.mesh
		for s in range(mesh.get_surface_count()):
			var orig := mesh.surface_get_material(s)
			var mname: String = orig.resource_name if (orig != null and orig.resource_name != "") else String(node.name)
			var key: String = mname.to_lower()
			if not mat_cache.has(key):
				mat_cache[key] = build_character_material(mname, char_id, is_clone)
			node.set_surface_override_material(s, mat_cache[key])
			count += 1
	for ch in node.get_children():
		count += _apply_recursive(ch, char_id, is_clone, mat_cache)
	return count

func build_arena_stone_material(repeat := Vector3(16, 16, 1)) -> StandardMaterial3D:
	var s := _get_cached("arenaStone", func(): return create_stone_pbr(Color(0.14, 0.17, 0.23), Color(0.05, 0.06, 0.09)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, repeat, 0.45)
	mat.roughness_texture = null
	mat.metallic = 0.04
	mat.roughness = 0.88
	return mat

func build_pillar_stone_material() -> StandardMaterial3D:
	var s := _get_cached("pillarStone", func(): return create_stone_pbr(Color(0.11, 0.13, 0.18), Color(0.04, 0.05, 0.07)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(2, 4, 1), 0.58)
	mat.roughness_texture = null
	mat.metallic = 0.10
	mat.roughness = 0.82
	return mat

func build_forged_metal_material() -> StandardMaterial3D:
	var s := _get_cached("forgedMetal", func(): return create_metal_pbr(Color(0.24, 0.28, 0.35)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(3, 1, 1), 1.35)
	mat.metallic = 0.92
	mat.roughness = 0.38
	mat.clearcoat_enabled = true
	mat.clearcoat = 0.32
	return mat

func build_citadel_environment() -> Environment:
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.05, 0.08, 0.16)
	sky_mat.sky_horizon_color = Color(0.19, 0.24, 0.38)
	sky_mat.ground_bottom_color = Color(0.06, 0.09, 0.12)
	sky_mat.ground_horizon_color = Color(0.10, 0.19, 0.21)
	sky_mat.sun_angle_max = 18.0
	sky_mat.sun_curve = 0.15
	sky_mat.energy_multiplier = 1.35

	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 0.85
	env.ambient_light_energy = 0.95
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.12
	env.glow_enabled = true
	env.glow_intensity = 0.35
	env.glow_strength = 0.80
	env.glow_bloom = 0.08
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	env.fog_enabled = true
	env.fog_light_color = Color(0.09, 0.12, 0.20)
	env.fog_density = 0.0065
	env.fog_sky_affect = 0.25
	return env
