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
			var shift := _rng.randf_range(-0.045, 0.045)
			var tcol := Color(clampf(base_col.r + shift, 0.0, 1.0), clampf(base_col.g + shift, 0.0, 1.0), clampf(base_col.b + shift, 0.0, 1.0))
			var x0 := tx * step + 4
			var y0 := ty * step + 4
			var tw := step - 8
			var th := step - 8
			a.fill_rect(Rect2i(x0, y0, tw, th), tcol)
			var hv := _rng.randf_range(0.72, 0.90)
			h.fill_rect(Rect2i(x0, y0, tw, th), Color(hv, hv, hv))
			var rv := _rng.randf_range(0.42, 0.64)
			r.fill_rect(Rect2i(x0, y0, tw, th), Color(rv, rv, rv))
			# Subtle chiseled bevel: light rim on top/left inner edges, dark shade on bottom/right
			_blend_rect(a, x0, y0, tw, 3, Color.WHITE, 0.14)
			_blend_rect(a, x0, y0, 3, th, Color.WHITE, 0.12)
			_blend_rect(a, x0, y0 + th - 3, tw, 3, Color.BLACK, 0.22)
			_blend_rect(a, x0 + tw - 3, y0, 3, th, Color.BLACK, 0.20)
			_blend_rect(h, x0, y0, tw, 3, Color(0.96, 0.96, 0.96), 0.55)
			_blend_rect(h, x0, y0, 3, th, Color(0.96, 0.96, 0.96), 0.50)
			_blend_rect(h, x0, y0 + th - 3, tw, 3, Color(0.32, 0.32, 0.32), 0.50)
			_blend_rect(h, x0 + tw - 3, y0, 3, th, Color(0.32, 0.32, 0.32), 0.45)

	for _i in range(2000):
		var x := _rng.randi_range(0, size - 3)
		var y := _rng.randi_range(0, size - 3)
		var s := 3 if _rng.randf() > 0.78 else 2
		var bright := _rng.randf() > 0.5
		_blend_rect(a, x, y, s, s, Color.WHITE if bright else Color.BLACK, 0.055 if bright else 0.09)
		_blend_rect(h, x, y, s, s, Color.WHITE if bright else Color.BLACK, 0.18 if bright else 0.22)
		_blend_rect(r, x, y, s, s, Color(0.32, 0.32, 0.32) if bright else Color(0.84, 0.84, 0.84), 0.20)

	# Crisp obsidian micro-cracks across flagstones
	for _c in range(14):
		var cx := _rng.randi_range(0, size - 1)
		var cy := _rng.randi_range(0, size - 1)
		var segs := _rng.randi_range(8, 16)
		var ang := _rng.randf() * TAU
		for _s in range(segs):
			ang += _rng.randf_range(-0.65, 0.65)
			var step_ln := _rng.randi_range(4, 9)
			for k in range(step_ln):
				var px := posmod(cx + int(round(cos(ang) * k)), size)
				var py := posmod(cy + int(round(sin(ang) * k)), size)
				_blend_rect(a, px, py, 2, 2, mortar_col, 0.58)
				_blend_rect(h, px, py, 2, 2, Color(0.18, 0.18, 0.18), 0.65)
				_blend_rect(r, px, py, 2, 2, Color(0.92, 0.92, 0.92), 0.60)
				_blend_rect(o, px, py, 2, 2, Color(0.34, 0.34, 0.34), 0.45)
			cx = posmod(cx + int(round(cos(ang) * step_ln)), size)
			cy = posmod(cy + int(round(sin(ang) * step_ln)), size)

	for i in range(tiles + 1):
		var pos := clampi(i * step, 0, size - 1)
		_blend_rect(o, pos - 5, 0, 10, size, Color(0.28, 0.28, 0.28), 0.55)
		_blend_rect(o, 0, pos - 5, size, 10, Color(0.28, 0.28, 0.28), 0.55)
		a.fill_rect(Rect2i(maxi(0, pos - 2), 0, mini(5, size - maxi(0, pos - 2)), size), mortar_col)
		a.fill_rect(Rect2i(0, maxi(0, pos - 2), size, mini(5, size - maxi(0, pos - 2))), mortar_col)
		h.fill_rect(Rect2i(maxi(0, pos - 3), 0, mini(7, size - maxi(0, pos - 3)), size), Color(0.12, 0.12, 0.12))
		h.fill_rect(Rect2i(0, maxi(0, pos - 3), size, mini(7, size - maxi(0, pos - 3))), Color(0.12, 0.12, 0.12))
		r.fill_rect(Rect2i(maxi(0, pos - 3), 0, mini(7, size - maxi(0, pos - 3)), size), Color(0.94, 0.94, 0.94))
		r.fill_rect(Rect2i(0, maxi(0, pos - 3), size, mini(7, size - maxi(0, pos - 3))), Color(0.94, 0.94, 0.94))

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 3.1),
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

func create_nano_armor_pbr(base_col: Color, seam_col: Color, hi_col: Color, hex_weave := true) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col); h.fill(Color(0.66, 0.66, 0.66)); r.fill(Color(0.26, 0.26, 0.26)); o.fill(Color(0.97, 0.97, 0.97))

	var step := size / 2
	for py in range(2):
		for px in range(2):
			var sh := 0.035 if ((px + py) % 2 == 0) else -0.03
			var pc := Color(clampf(base_col.r + sh, 0, 1), clampf(base_col.g + sh, 0, 1), clampf(base_col.b + sh, 0, 1))
			a.fill_rect(Rect2i(px * step + 3, py * step + 3, step - 6, step - 6), pc)
	# Brushed titanium grain
	for _i in range(1400):
		var x := _rng.randi_range(0, size - 1)
		var y := _rng.randi_range(0, size - 1)
		var ln := _rng.randi_range(14, 48)
		var hi := _rng.randf() > 0.5
		_blend_rect(a, x, y, ln, 1, hi_col if hi else Color.BLACK, 0.07 if hi else 0.06)
		_blend_rect(h, x, y, ln, 1, Color.WHITE if hi else Color.BLACK, 0.14)
		_blend_rect(r, x, y, ln, 1, Color(0.14, 0.14, 0.14) if hi else Color(0.46, 0.46, 0.46), 0.26)
	# Optional micro hex pattern
	if hex_weave:
		var sy := 16
		while sy < size:
			var sx := 16
			while sx < size:
				_draw_ring(h, float(sx + (8 if (sy / 16) % 2 == 1 else 0)), float(sy), 6.0, 7.2, Color(0.50, 0.50, 0.50))
				sx += 18
			sy += 16
	# Recessed panel seams + AO + edge highlights
	for pos in [0, step]:
		_blend_rect(o, pos - 4, 0, 8, size, Color(0.32, 0.32, 0.32), 0.65)
		_blend_rect(o, 0, pos - 4, size, 8, Color(0.32, 0.32, 0.32), 0.65)
		a.fill_rect(Rect2i(pos, 0, 3, size), seam_col); a.fill_rect(Rect2i(0, pos, size, 3), seam_col)
		h.fill_rect(Rect2i(pos, 0, 3, size), Color(0.12, 0.12, 0.12)); h.fill_rect(Rect2i(0, pos, size, 3), Color(0.12, 0.12, 0.12))
		r.fill_rect(Rect2i(pos, 0, 3, size), Color(0.68, 0.68, 0.68)); r.fill_rect(Rect2i(0, pos, size, 3), Color(0.68, 0.68, 0.68))
		_blend_rect(a, pos + 3, 0, 2, size, hi_col, 0.22); _blend_rect(a, 0, pos + 3, size, 2, hi_col, 0.22)
	# Corner fasteners
	for py in range(2):
		for px in range(2):
			for ov in [Vector2i(10, 10), Vector2i(step - 10, 10), Vector2i(10, step - 10), Vector2i(step - 10, step - 10)]:
				_draw_circle_soft(a, px * step + ov.x, py * step + ov.y, 3, hi_col, 0.55)
				_draw_circle_soft(h, px * step + ov.x, py * step + ov.y, 3, Color(0.95, 0.95, 0.95), 0.9)
				_draw_circle_soft(r, px * step + ov.x, py * step + ov.y, 3, Color(0.16, 0.16, 0.16), 0.9)
	return {"albedo": _finalize_tex(a), "normal": _height_to_normal(h, 2.1), "roughness": _finalize_tex(r), "ao": _finalize_tex(o)}

func create_engraved_bronze_pbr(base_col: Color, hi_col: Color, patina_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col); h.fill(Color(0.60, 0.60, 0.60)); r.fill(Color(0.32, 0.32, 0.32)); o.fill(Color(0.94, 0.94, 0.94))
	for _i in range(900):
		var cx := _rng.randi_range(0, size - 1)
		var cy := _rng.randi_range(0, size - 1)
		var rad := _rng.randi_range(2, 6)
		var hi := _rng.randf() > 0.48
		_draw_circle_soft(a, cx, cy, rad, hi_col if hi else patina_col, 0.10)
		_draw_circle_soft(h, cx, cy, rad, Color(0.86, 0.86, 0.86) if hi else Color(0.36, 0.36, 0.36), 0.24)
		_draw_circle_soft(r, cx, cy, rad, Color(0.20, 0.20, 0.20) if hi else Color(0.52, 0.52, 0.52), 0.26)
	for by in [32, 128, 224]:
		_blend_rect(o, 0, by - 5, size, 10, Color(0.42, 0.42, 0.42), 0.55)
		a.fill_rect(Rect2i(0, by - 1, size, 3), hi_col)
		h.fill_rect(Rect2i(0, by - 2, size, 4), Color(0.94, 0.94, 0.94))
		r.fill_rect(Rect2i(0, by - 2, size, 4), Color(0.18, 0.18, 0.18))
	return {"albedo": _finalize_tex(a), "normal": _height_to_normal(h, 2.3), "roughness": _finalize_tex(r), "ao": _finalize_tex(o)}

func create_embroidered_cloth_pbr(base_col: Color, weave_col: Color, border_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col); h.fill(Color(0.48, 0.48, 0.48)); r.fill(Color(0.86, 0.86, 0.86)); o.fill(Color(0.94, 0.94, 0.94))
	var weave := 4
	var y := 0
	while y < size:
		var x := 0
		while x < size:
			var over := (((x / weave) + (y / weave)) % 2) == 0
			_blend_rect(a, x, y, weave - 1, weave - 1, weave_col if over else base_col, 0.16 if over else 0.12)
			h.fill_rect(Rect2i(x, y, mini(weave - 1, size - x), mini(weave - 1, size - y)), Color(0.78, 0.78, 0.78) if over else Color(0.35, 0.35, 0.35))
			r.fill_rect(Rect2i(x, y, mini(weave - 1, size - x), mini(weave - 1, size - y)), Color(0.76, 0.76, 0.76) if over else Color(0.92, 0.92, 0.92))
			x += weave
		y += weave
	# Vertical fold AO
	for px in range(0, size, 2):
		var sh := cos((float(px) / float(size)) * PI * 6.0)
		if sh < 0.0:
			_blend_rect(o, px, 0, 2, size, Color(0.35, 0.35, 0.35), -sh * 0.30)
	# Ornate embroidered border trim on side & bottom hems
	for rect in [Rect2i(9, 0, 6, size), Rect2i(size - 15, 0, 6, size), Rect2i(18, 0, 2, size), Rect2i(size - 20, 0, 2, size), Rect2i(0, size - 24, size, 8), Rect2i(0, size - 12, size, 4)]:
		a.fill_rect(rect, border_col)
		h.fill_rect(rect, Color(0.95, 0.95, 0.95))
		r.fill_rect(rect, Color(0.30, 0.30, 0.30))
	return {"albedo": _finalize_tex(a), "normal": _height_to_normal(h, 1.9), "roughness": _finalize_tex(r), "ao": _finalize_tex(o)}

func create_hex_scale_pbr(base_col: Color, seam_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(seam_col); h.fill(Color(0.08, 0.08, 0.08)); r.fill(Color(0.88, 0.88, 0.88)); o.fill(Color(0.28, 0.28, 0.28))
	var step := 22
	for row in range(-1, int(size / step) + 2):
		for col in range(-1, int(size / step) + 2):
			var cx := col * step + (0 if row % 2 == 0 else step / 2)
			var cy := row * step
			_draw_circle_soft(o, cx, cy, 10, Color(0.96, 0.96, 0.96), 0.95)
			_draw_circle_soft(a, cx, cy, 9, base_col, 0.95)
			_draw_circle_soft(a, cx, cy - 1, 5, Color.WHITE, 0.09)
			_draw_circle_soft(h, cx, cy, 9, Color(0.76, 0.76, 0.76), 0.95)
			_draw_circle_soft(h, cx, cy, 5, Color(0.98, 0.98, 0.98), 0.95)
			_draw_circle_soft(r, cx, cy, 9, Color(0.27, 0.27, 0.27), 0.95)
	return {"albedo": _finalize_tex(a), "normal": _height_to_normal(h, 3.0), "roughness": _finalize_tex(r), "ao": _finalize_tex(o)}

func create_basalt_pbr(base_col: Color, crack_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col); h.fill(Color(0.64, 0.64, 0.64)); r.fill(Color(0.86, 0.86, 0.86)); o.fill(Color(0.92, 0.92, 0.92))
	for _i in range(1300):
		var cx := _rng.randi_range(0, size - 1)
		var cy := _rng.randi_range(0, size - 1)
		var rad := _rng.randi_range(2, 6)
		var hi := _rng.randf() > 0.52
		var is_crack := _rng.randf() > 0.91
		_draw_circle_soft(a, cx, cy, rad, crack_col if is_crack else (Color.WHITE if hi else Color.BLACK), 0.55 if is_crack else (0.06 if hi else 0.14))
		_draw_circle_soft(h, cx, cy, rad, Color(0.10, 0.10, 0.10) if is_crack else (Color(0.93, 0.93, 0.93) if hi else Color(0.16, 0.16, 0.16)), 0.42)
		_draw_circle_soft(r, cx, cy, rad, Color(0.30, 0.30, 0.30) if is_crack else (Color(0.66, 0.66, 0.66) if hi else Color(0.96, 0.96, 0.96)), 0.32)
		if is_crack or (not hi and rad > 3):
			_draw_circle_soft(o, cx, cy, rad + 1, Color(0.32, 0.32, 0.32), 0.45)
	return {"albedo": _finalize_tex(a), "normal": _height_to_normal(h, 3.3), "roughness": _finalize_tex(r), "ao": _finalize_tex(o)}

func create_crystal_pbr(base_col: Color, hi_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col); h.fill(Color(0.54, 0.54, 0.54)); r.fill(Color(0.16, 0.16, 0.16)); o.fill(Color(0.94, 0.94, 0.94))
	for _i in range(75):
		var x := _rng.randi_range(0, size - 24)
		var y := _rng.randi_range(0, size - 24)
		var rw := _rng.randi_range(16, 46)
		var rh := _rng.randi_range(16, 46)
		var hi := _rng.randf() > 0.44
		_blend_rect(a, x, y, rw, rh, hi_col if hi else base_col, 0.34)
		_blend_rect(h, x, y, rw, rh, Color(0.96, 0.96, 0.96) if hi else Color(0.25, 0.25, 0.25), 0.68)
		_blend_rect(r, x, y, rw, rh, Color(0.09, 0.09, 0.09) if hi else Color(0.34, 0.34, 0.34), 0.68)
	return {"albedo": _finalize_tex(a), "normal": _height_to_normal(h, 2.7), "roughness": _finalize_tex(r), "ao": _finalize_tex(o)}

func create_volcanic_rock_pbr(base_col: Color, crack_col: Color) -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var e := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(base_col)
	h.fill(Color(0.62, 0.62, 0.62))
	r.fill(Color(0.88, 0.88, 0.88))
	o.fill(Color(0.90, 0.90, 0.90))
	e.fill(Color.BLACK)

	# Rugged craggy basalt mineral patches & rocky facets
	for _i in range(1100):
		var cx := _rng.randi_range(0, size - 1)
		var cy := _rng.randi_range(0, size - 1)
		var rad := _rng.randi_range(3, 10)
		var hi := _rng.randf() > 0.50
		_draw_circle_soft(a, cx, cy, rad, Color(0.32, 0.28, 0.27) if hi else Color(0.03, 0.025, 0.025), 0.14 if hi else 0.22)
		_draw_circle_soft(h, cx, cy, rad, Color(0.94, 0.94, 0.94) if hi else Color(0.18, 0.18, 0.18), 0.36)
		_draw_circle_soft(r, cx, cy, rad, Color(0.68, 0.68, 0.68) if hi else Color(0.96, 0.96, 0.96), 0.30)
		if not hi:
			_draw_circle_soft(o, cx, cy, rad + 1, Color(0.35, 0.35, 0.35), 0.34)

	# Branching incandescent magma vein cracks wrapping seamlessly
	var ember_halo := crack_col.darkened(0.45)
	var hot_core := crack_col.lerp(Color(1.0, 0.92, 0.45), 0.55)
	for _v in range(18):
		var vx := float(_rng.randi_range(0, size - 1))
		var vy := float(_rng.randi_range(0, size - 1))
		var ang := _rng.randf() * TAU
		var steps := _rng.randi_range(12, 24)
		for _s in range(steps):
			ang += _rng.randf_range(-0.72, 0.72)
			var seg := _rng.randf_range(5.0, 11.0)
			var samples := int(ceil(seg))
			for k in range(samples):
				var px := posmod(int(round(vx + cos(ang) * float(k))), size)
				var py := posmod(int(round(vy + sin(ang) * float(k))), size)
				_draw_circle_soft(a, px, py, 3, ember_halo, 0.68)
				_draw_circle_soft(e, px, py, 3, ember_halo, 0.62)
				_draw_circle_soft(h, px, py, 3, Color(0.08, 0.08, 0.08), 0.80)
				_draw_circle_soft(r, px, py, 3, Color(0.24, 0.24, 0.24), 0.72)
				_draw_circle_soft(o, px, py, 4, Color(0.26, 0.26, 0.26), 0.55)
				_draw_circle_soft(a, px, py, 1, hot_core, 0.92)
				_draw_circle_soft(e, px, py, 1, hot_core, 0.95)
			vx = fposmod(vx + cos(ang) * seg, float(size))
			vy = fposmod(vy + sin(ang) * seg, float(size))

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 3.6),
		"roughness": _finalize_tex(r),
		"ao": _finalize_tex(o),
		"emission": _finalize_tex(e)
	}

func create_molten_lava_pbr() -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var e := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var inv_s := TAU / float(size)
	var crust_col := Color(0.09, 0.06, 0.06)
	var molten_mid := Color(1.0, 0.34, 0.02)
	var molten_hot := Color(1.0, 0.88, 0.28)
	var ember_edge := Color(0.62, 0.11, 0.01)

	for y in range(size):
		var fy := float(y) * inv_s
		for x in range(size):
			var fx := float(x) * inv_s
			# Seamless domain-warped harmonic turbulence
			var wx := fx + 0.55 * sin(fy * 2.0 + cos(fx * 3.0)) + 0.28 * cos(fy * 4.0 - fx * 2.0)
			var wy := fy + 0.55 * cos(fx * 2.0 + sin(fy * 3.0)) + 0.28 * sin(fx * 4.0 + fy * 2.0)
			var n := 0.5 + 0.28 * sin(wx * 2.0 + wy) + 0.22 * cos(wy * 3.0 - wx * 2.0)
			n += 0.14 * sin(wx * 5.0 - wy * 4.0) + 0.08 * cos(wx * 8.0 + wy * 7.0)
			var v := clampf(n, 0.0, 1.0)
			if v > 0.56:
				var t := clampf((v - 0.56) / 0.44, 0.0, 1.0)
				var col := molten_mid.lerp(molten_hot, pow(t, 1.4))
				a.set_pixel(x, y, col)
				e.set_pixel(x, y, col)
				var rv := lerpf(0.32, 0.18, t)
				r.set_pixel(x, y, Color(rv, rv, rv))
				var hv := lerpf(0.62, 0.90, t)
				h.set_pixel(x, y, Color(hv, hv, hv))
			elif v > 0.45:
				var t := (v - 0.45) / 0.11
				a.set_pixel(x, y, crust_col.lerp(ember_edge, t))
				e.set_pixel(x, y, Color.BLACK.lerp(ember_edge, t * 0.85))
				var rv := lerpf(0.88, 0.42, t)
				r.set_pixel(x, y, Color(rv, rv, rv))
				var hv := lerpf(0.42, 0.58, t)
				h.set_pixel(x, y, Color(hv, hv, hv))
			else:
				var grain := 0.85 + 0.15 * sin(fx * 19.0 + fy * 13.0) * cos(fx * 11.0 - fy * 17.0)
				a.set_pixel(x, y, Color(crust_col.r * grain, crust_col.g * grain, crust_col.b * grain))
				e.set_pixel(x, y, Color.BLACK)
				var rv := 0.88 + (grain - 0.85) * 0.4
				r.set_pixel(x, y, Color(rv, rv, rv))
				var hv := clampf(0.28 + (0.45 - v) * 0.65 + (grain - 0.9) * 0.5, 0.08, 0.65)
				h.set_pixel(x, y, Color(hv, hv, hv))

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.8),
		"roughness": _finalize_tex(r),
		"emission": _finalize_tex(e)
	}

func create_beach_sand_pbr() -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var inv_s := TAU / float(size)
	var base_gold := Color(0.79, 0.68, 0.47)
	var crest_light := Color(0.88, 0.78, 0.56)
	var trough_warm := Color(0.64, 0.53, 0.35)
	for y in range(size):
		var fy := float(y) * inv_s
		for x in range(size):
			var fx := float(x) * inv_s
			var ripple := sin(fy * 6.0 + sin(fx * 2.0) * 1.15 + cos(fx * 3.0 - fy) * 0.45) * 0.5 + 0.5
			var fine := sin(fx * 19.0 + fy * 17.0) * cos(fx * 23.0 - fy * 13.0)
			var speck := fposmod(sin(float(x) * 12.9898 + float(y) * 78.233) * 43758.5453, 1.0)
			var grain := (speck - 0.5) * 0.10 + fine * 0.03
			var col := trough_warm.lerp(base_gold, ripple).lerp(crest_light, maxf(0.0, ripple - 0.55) * 1.4)
			if speck > 0.96:
				col = col.lerp(Color(0.95, 0.92, 0.84), 0.45) # tiny shell flecks
			elif speck < 0.04:
				col = col.lerp(Color(0.38, 0.30, 0.20), 0.35) # mineral grains
			col = Color(clampf(col.r + grain, 0.0, 1.0), clampf(col.g + grain * 0.9, 0.0, 1.0), clampf(col.b + grain * 0.7, 0.0, 1.0))
			var hv := clampf(0.28 + ripple * 0.52 + grain * 0.8, 0.0, 1.0)
			var rv := clampf(0.84 + (1.0 - ripple) * 0.08 + (speck - 0.5) * 0.05, 0.80, 0.96)
			var av := clampf(0.86 + ripple * 0.14, 0.75, 1.0)
			a.set_pixel(x, y, col)
			h.set_pixel(x, y, Color(hv, hv, hv))
			r.set_pixel(x, y, Color(rv, rv, rv))
			o.set_pixel(x, y, Color(av, av, av))
	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.2),
		"roughness": _finalize_tex(r),
		"ao": _finalize_tex(o)
	}

func create_jungle_floor_pbr() -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var inv_s := TAU / float(size)
	var moss_bright := Color(0.18, 0.36, 0.11)
	var moss_deep := Color(0.09, 0.22, 0.07)
	var soil_dark := Color(0.16, 0.12, 0.07)
	var leaf_dry := Color(0.32, 0.24, 0.10)
	for y in range(size):
		var fy := float(y) * inv_s
		for x in range(size):
			var fx := float(x) * inv_s
			var patch := 0.5 + 0.30 * sin(fx * 3.0 + cos(fy * 2.0) * 1.2) + 0.20 * cos(fy * 4.0 - sin(fx * 3.0))
			var root_n := absf(sin(fx * 5.0 + sin(fy * 3.0) * 1.6)) * 0.5 + absf(cos(fy * 6.0 - fx * 2.0)) * 0.5
			var n2 := fposmod(sin(float(x) * 17.13 + float(y) * 53.71) * 19431.7, 1.0)
			var col := soil_dark.lerp(moss_deep, clampf(patch * 1.3, 0.0, 1.0))
			col = col.lerp(moss_bright, clampf((patch - 0.45) * 1.8, 0.0, 1.0))
			if n2 > 0.90 and patch < 0.62:
				col = col.lerp(leaf_dry, 0.48)
			var grain := (n2 - 0.5) * 0.06
			col = Color(clampf(col.r + grain, 0.0, 1.0), clampf(col.g + grain, 0.0, 1.0), clampf(col.b + grain * 0.6, 0.0, 1.0))
			var hv := clampf(0.25 + patch * 0.42 + root_n * 0.20 + grain, 0.0, 1.0)
			var rv := clampf(0.82 + (1.0 - patch) * 0.14, 0.76, 0.97)
			var av := clampf(0.68 + hv * 0.32, 0.55, 1.0)
			a.set_pixel(x, y, col)
			h.set_pixel(x, y, Color(hv, hv, hv))
			r.set_pixel(x, y, Color(rv, rv, rv))
			o.set_pixel(x, y, Color(av, av, av))
	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.9),
		"roughness": _finalize_tex(r),
		"ao": _finalize_tex(o)
	}

func create_tree_bark_pbr() -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var inv_s := TAU / float(size)
	var bark_ridge := Color(0.29, 0.21, 0.14)
	var bark_deep := Color(0.11, 0.08, 0.05)
	var moss_tint := Color(0.14, 0.27, 0.09)
	for y in range(size):
		var fy := float(y) * inv_s
		for x in range(size):
			var fx := float(x) * inv_s
			var warp := sin(fy * 2.0 + cos(fx * 3.0)) * 0.55
			var furrow := sin(fx * 11.0 + warp * 3.2) * 0.5 + 0.5
			var fine := sin(fx * 27.0 - fy * 3.0) * 0.25 + cos(fy * 12.0 + fx * 5.0) * 0.15
			var ridge := clampf(furrow * 0.78 + fine * 0.22 + 0.12, 0.0, 1.0)
			var moss := clampf((sin(fy * 3.0 + fx * 2.0) * 0.5 + 0.5) - 0.62, 0.0, 1.0) * 1.6 * (1.0 - ridge * 0.5)
			var col := bark_deep.lerp(bark_ridge, ridge).lerp(moss_tint, clampf(moss, 0.0, 0.55))
			var rv := clampf(0.94 - ridge * 0.10, 0.78, 0.98)
			var av := clampf(0.50 + ridge * 0.50, 0.45, 1.0)
			a.set_pixel(x, y, col)
			h.set_pixel(x, y, Color(ridge, ridge, ridge))
			r.set_pixel(x, y, Color(rv, rv, rv))
			o.set_pixel(x, y, Color(av, av, av))
	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 3.6),
		"roughness": _finalize_tex(r),
		"ao": _finalize_tex(o)
	}

func create_jungle_foliage_pbr() -> Dictionary:
	var size := 256
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var o := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var inv_s := TAU / float(size)
	var leaf_dark := Color(0.06, 0.20, 0.06)
	var leaf_mid := Color(0.14, 0.39, 0.11)
	var leaf_sun := Color(0.30, 0.54, 0.14)
	for y in range(size):
		var fy := float(y) * inv_s
		for x in range(size):
			var fx := float(x) * inv_s
			var cluster := 0.5 + 0.32 * sin(fx * 5.0 + cos(fy * 4.0)) + 0.22 * cos(fy * 6.0 - sin(fx * 5.0))
			var vein := absf(sin((fx * 10.0 + fy * 10.0) + sin(fx * 3.0) * 1.1))
			var leaf_var := clampf(cluster * 0.72 + vein * 0.28, 0.0, 1.0)
			var col := leaf_dark.lerp(leaf_mid, clampf(leaf_var * 1.35, 0.0, 1.0))
			col = col.lerp(leaf_sun, clampf((leaf_var - 0.58) * 2.1, 0.0, 1.0))
			var rv := clampf(0.58 + (1.0 - leaf_var) * 0.24, 0.50, 0.88)
			var av := clampf(0.58 + leaf_var * 0.42, 0.52, 1.0)
			a.set_pixel(x, y, col)
			h.set_pixel(x, y, Color(leaf_var, leaf_var, leaf_var))
			r.set_pixel(x, y, Color(rv, rv, rv))
			o.set_pixel(x, y, Color(av, av, av))
	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.8),
		"roughness": _finalize_tex(r),
		"ao": _finalize_tex(o)
	}

# Exports Terrain3D v1.1 packed RGBA8 ImageTexture pairs (256x256 with mipmaps):
#   albedo_height:    RGB = Albedo, A = Height (for height blending)
#   normal_roughness: RGB = Tangent-Space Normal, A = Roughness
func build_terrain3d_packed_pair(kind: String) -> Dictionary:
	var cache_key := "t3d_packed_" + kind
	if _tex_cache.has(cache_key):
		return _tex_cache[cache_key]

	var pbr: Dictionary
	var norm_strength := 3.1
	if kind == "volcanic_cliff":
		pbr = _get_cached("t3dVolcanicCliff", func(): return create_volcanic_rock_pbr(Color(0.11, 0.085, 0.08), Color(0.75, 0.22, 0.02)))
		norm_strength = 3.6
	elif kind == "island_sandstone":
		pbr = _get_cached("t3dIslandSandstone", func(): return create_stone_pbr(Color(0.54, 0.43, 0.30), Color(0.24, 0.17, 0.11)))
		norm_strength = 3.1
	elif kind == "island_beach_sand":
		pbr = _get_cached("t3dIslandBeachSand", func(): return create_beach_sand_pbr())
		norm_strength = 2.4
	elif kind == "island_jungle_floor":
		pbr = _get_cached("t3dIslandJungleFloor", func(): return create_jungle_floor_pbr())
		norm_strength = 3.0
	elif kind == "island_temple_stone":
		pbr = _get_cached("t3dIslandTempleStone", func(): return create_stone_pbr(Color(0.54, 0.44, 0.28), Color(0.14, 0.22, 0.12)))
		norm_strength = 3.3
	elif kind == "island_castle_stone":
		pbr = _get_cached("t3dIslandCastleStone", func(): return create_stone_pbr(Color(0.19, 0.19, 0.22), Color(0.07, 0.07, 0.09)))
		norm_strength = 3.5
	elif kind == "island_cliff":
		pbr = _get_cached("t3dIslandCliff", func(): return create_volcanic_rock_pbr(Color(0.16, 0.15, 0.14), Color(0.16, 0.24, 0.12)))
		norm_strength = 3.6
	else:
		pbr = _get_cached("arenaStone", func(): return create_stone_pbr(Color(0.14, 0.17, 0.23), Color(0.05, 0.06, 0.09)))
		norm_strength = 3.1

	var alb_src: Image = (pbr["albedo"] as ImageTexture).get_image()
	var nrm_src: Image = (pbr["normal"] as ImageTexture).get_image()
	var rgh_src: Image = (pbr["roughness"] as ImageTexture).get_image()
	if alb_src.is_compressed():
		alb_src.decompress()
	if nrm_src.is_compressed():
		nrm_src.decompress()
	if rgh_src.is_compressed():
		rgh_src.decompress()

	var w := alb_src.get_width()
	var h := alb_src.get_height()
	var alb_ht := Image.create(w, h, false, Image.FORMAT_RGBA8)
	var nrm_rgh := Image.create(w, h, false, Image.FORMAT_RGBA8)

	# Derive clean height channel from albedo luminance +AO/normal contrast (scaled for smooth Terrain3D blending)
	var ao_src: Image = (pbr["ao"] as ImageTexture).get_image() if pbr.has("ao") else null
	if ao_src != null and ao_src.is_compressed():
		ao_src.decompress()

	for y in range(h):
		for x in range(w):
			var ac := alb_src.get_pixel(x, y)
			var nc := nrm_src.get_pixel(x, y)
			var rc := rgh_src.get_pixel(x, y)
			var ao_v := ao_src.get_pixel(x, y).r if ao_src != null else 1.0
			var lum := ac.r * 0.299 + ac.g * 0.587 + ac.b * 0.114
			var ht := clampf(lum * 1.45 * ao_v + (nc.b - 0.5) * (0.25 if norm_strength > 3.2 else 0.18), 0.0, 1.0)
			alb_ht.set_pixel(x, y, Color(ac.r, ac.g, ac.b, ht))
			nrm_rgh.set_pixel(x, y, Color(nc.r, nc.g, nc.b, clampf(rc.r, 0.0, 1.0)))

	var pair := {
		"albedo_height": _finalize_tex(alb_ht),
		"normal_roughness": _finalize_tex(nrm_rgh)
	}
	_tex_cache[cache_key] = pair
	return pair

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

func create_doom_titanium_pbr() -> Dictionary:
	var size := 512
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var m := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(Color(0.58, 0.62, 0.68))
	h.fill(Color(0.58, 0.58, 0.58))
	r.fill(Color(0.32, 0.32, 0.32))
	m.fill(Color(0.96, 0.96, 0.96))

	# Fine directional brushed titanium streaks
	for _i in range(3400):
		var x := _rng.randi_range(0, size - 1)
		var y := _rng.randi_range(0, size - 1)
		var ln := _rng.randi_range(28, 110)
		var bright := _rng.randf() > 0.48
		_blend_rect(a, x, y, ln, 1, Color.WHITE if bright else Color(0.18, 0.21, 0.26), 0.06 if bright else 0.07)
		_blend_rect(h, x, y, ln, 1, Color(0.84, 0.84, 0.84) if bright else Color(0.36, 0.36, 0.36), 0.18)
		_blend_rect(r, x, y, ln, 1, Color(0.20, 0.20, 0.20) if bright else Color(0.46, 0.46, 0.46), 0.26)

	# Subtle hammered steel variation + battle-wear micro-scratches
	for _s in range(180):
		var sx := _rng.randi_range(0, size - 1)
		var sy := _rng.randi_range(0, size - 1)
		var dx := _rng.randf_range(-1.0, 1.0)
		var dy := _rng.randf_range(-1.0, 1.0)
		var n := maxf(0.1, sqrt(dx * dx + dy * dy))
		dx /= n; dy /= n
		var sl := _rng.randi_range(10, 34)
		for k in range(sl):
			var px := posmod(sx + int(round(dx * k)), size)
			var py := posmod(sy + int(round(dy * k)), size)
			_blend_rect(a, px, py, 1, 1, Color(0.88, 0.92, 0.98), 0.22)
			_blend_rect(h, px, py, 1, 1, Color(0.26, 0.26, 0.26), 0.35)
			_blend_rect(r, px, py, 1, 1, Color(0.18, 0.18, 0.18), 0.48)

	# Machined panel seam + forged rivets
	_blend_rect(a, 0, 0, size, 4, Color(0.12, 0.14, 0.18), 0.55)
	_blend_rect(a, 0, 0, 4, size, Color(0.12, 0.14, 0.18), 0.55)
	h.fill_rect(Rect2i(0, 0, size, 4), Color(0.18, 0.18, 0.18))
	h.fill_rect(Rect2i(0, 0, 4, size), Color(0.18, 0.18, 0.18))
	for rv in [Vector2i(24, 24), Vector2i(size - 24, 24), Vector2i(24, size - 24), Vector2i(size - 24, size - 24)]:
		_draw_circle_soft(h, rv.x, rv.y, 7, Color(0.98, 0.98, 0.98), 0.92)
		_draw_circle_soft(a, rv.x, rv.y, 6, Color(0.88, 0.91, 0.95), 0.25)
		_draw_circle_soft(r, rv.x, rv.y, 7, Color(0.18, 0.18, 0.18), 0.88)

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 2.35),
		"roughness": _finalize_tex(r),
		"metallic": _finalize_tex(m)
	}

func create_doom_velvet_pbr() -> Dictionary:
	var size := 512
	var a := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var h := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var r := Image.create(size, size, false, Image.FORMAT_RGBA8)
	a.fill(Color(0.52, 0.58, 0.54))
	h.fill(Color(0.48, 0.48, 0.48))
	r.fill(Color(0.84, 0.84, 0.84))

	# Fine diagonal heavy-wool / royal velvet twill weave
	var weave := 4
	for y in range(0, size, weave):
		for x in range(0, size, weave):
			var diag := ((x / weave) + (y / weave)) % 4
			var hi := (diag == 0 or diag == 1)
			_blend_rect(a, x, y, weave, weave, Color(0.68, 0.76, 0.70) if hi else Color(0.36, 0.42, 0.38), 0.28)
			h.fill_rect(Rect2i(x, y, mini(weave, size - x), mini(weave, size - y)), Color(0.76, 0.76, 0.76) if hi else Color(0.32, 0.32, 0.32))
			r.fill_rect(Rect2i(x, y, mini(weave, size - x), mini(weave, size - y)), Color(0.74, 0.74, 0.74) if hi else Color(0.92, 0.92, 0.92))

	# Soft vertical fabric grain fibers
	for _i in range(2800):
		var rx := _rng.randi_range(0, size - 2)
		var ry := _rng.randi_range(0, size - 16)
		var fl := _rng.randi_range(4, 14)
		var bright := _rng.randf() > 0.5
		_blend_rect(a, rx, ry, 1, fl, Color.WHITE if bright else Color.BLACK, 0.045)
		_blend_rect(h, rx, ry, 1, fl, Color.WHITE if bright else Color.BLACK, 0.14)

	return {
		"albedo": _finalize_tex(a),
		"normal": _height_to_normal(h, 1.95),
		"roughness": _finalize_tex(r)
	}

func build_doom_aaa_material(mat_name: String, is_clone := false) -> Material:
	var n := mat_name.to_lower()
	# Eyes stay crisp StandardMaterial3D
	if "sclera" in n or "pupil" in n or "lash" in n or "iris" in n or "teeth" in n or "tongue" in n or "mouthcavity" in n:
		return build_character_material(mat_name, "doom", is_clone)
	# Chainmail, leather, bandage & skin stay rich high-res StandardMaterial3D
	if "chainmail" in n or "blackleather" in n or "armbandage" in n or "doomskin" in n:
		return build_character_material(mat_name, "doom", is_clone)

	# Royal Velvet Mantle & Inner Crimson-Obsidian Quilted Lining
	if "wovenhoodgreen" in n or "doomembossedgreen" in n or "doompants" in n or "doomcapelining" in n:
		var vel := _get_cached("doomVelvet512", func(): return create_doom_velvet_pbr())
		var sm := ShaderMaterial.new()
		sm.shader = load("res://shaders/doom_cape.gdshader") as Shader
		sm.set_shader_parameter("albedo_tex", vel["albedo"])
		sm.set_shader_parameter("normal_tex", vel["normal"])
		sm.set_shader_parameter("roughness_tex", vel["roughness"])
		sm.set_shader_parameter("uv_scale", Vector2(4.0, 4.0) if "hood" in n or "lining" in n else Vector2(3.0, 3.0))
		sm.set_shader_parameter("is_inner_lining", 1.0 if "doomcapelining" in n else 0.0)
		sm.set_shader_parameter("is_clone_tint", 1.0 if is_clone else 0.0)
		if "doompants" in n:
			sm.set_shader_parameter("base_tint", Color(0.036, 0.145, 0.090))
			sm.set_shader_parameter("fold_tint", Color(0.014, 0.055, 0.032))
		elif "doomembossedgreen" in n:
			sm.set_shader_parameter("base_tint", Color(0.052, 0.235, 0.140))
			sm.set_shader_parameter("fold_tint", Color(0.020, 0.082, 0.048))
		return sm

	# Battle-Worn Forged Titanium, Gunmetal Mask, Antique Gold & Arcane Emerald Runes
	var tit := _get_cached("doomTitanium512", func(): return create_doom_titanium_pbr())
	var am := ShaderMaterial.new()
	am.shader = load("res://shaders/doom_armor.gdshader") as Shader
	am.set_shader_parameter("albedo_tex", tit["albedo"])
	am.set_shader_parameter("normal_tex", tit["normal"])
	am.set_shader_parameter("roughness_tex", tit["roughness"])
	am.set_shader_parameter("uv_scale", Vector2(2.6, 2.6))
	am.set_shader_parameter("is_clone_tint", 1.0 if is_clone else 0.0)
	if "doomarcanerune" in n or "mysticflame" in n:
		am.set_shader_parameter("material_mode", 3)
	elif "doomgoldtrim" in n or "silverclasp" in n:
		am.set_shader_parameter("material_mode", 2)
	elif "doomsilverdark" in n or "forgediron" in n or "ironcrevice" in n:
		am.set_shader_parameter("material_mode", 1)
	else:
		am.set_shader_parameter("material_mode", 0)
	return am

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
		if "doomarcanerune" in n:
			mat.albedo_color = Color(0.55, 1.0, 0.78)
			mat.emission_enabled = true
			mat.emission = Color(0.15, 0.96, 0.52)
			mat.emission_energy_multiplier = 2.6
			mat.roughness = 0.14
			return mat
		if "doomcapelining" in n:
			mat.albedo_color = Color(0.18, 0.045, 0.075)
			mat.metallic = 0.08
			mat.roughness = 0.62
			mat.rim_enabled = true
			mat.rim = 0.32
			return mat
		if "doomgoldtrim" in n or "silverclasp" in n:
			var s := _get_cached("doomTitanium512", func(): return create_doom_titanium_pbr())
			_apply_set(mat, s, Vector3(2.4, 2.4, 1), 1.05)
			mat.albedo_color = Color(0.95, 0.76, 0.30)
			mat.metallic = 0.96
			mat.roughness = 0.28
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.55
			mat.clearcoat_roughness = 0.15
		elif "chainmail" in n:
			var s := _get_cached("chainmail", func(): return create_chainmail_pbr())
			_apply_set(mat, s, Vector3(5, 5, 1), 1.35)
			mat.metallic = 0.94
			mat.roughness = 0.42
		elif "doomsilverdark" in n or "forgediron" in n or "ironcrevice" in n:
			var s := _get_cached("doomTitanium512", func(): return create_doom_titanium_pbr())
			_apply_set(mat, s, Vector3(2.4, 2.4, 1), 1.2)
			mat.albedo_color = Color(0.28, 0.32, 0.38) if "crevice" in n else Color(0.52, 0.57, 0.64)
			mat.metallic = 0.95
			mat.roughness = 0.38
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.36
			mat.clearcoat_roughness = 0.20
		elif "doomtitanium" in n or "doomsilver" in n:
			var s := _get_cached("doomTitanium512", func(): return create_doom_titanium_pbr())
			_apply_set(mat, s, Vector3(2.4, 2.4, 1), 1.1)
			mat.albedo_color = Color(0.86, 0.90, 0.96)
			mat.metallic = 0.96
			mat.roughness = 0.30
			mat.clearcoat_enabled = true
			mat.clearcoat = 0.45
			mat.clearcoat_roughness = 0.16
		elif "doomembossedgreen" in n or "wovenhoodgreen" in n or "doompants" in n:
			var s := _get_cached("doomRoyalEmbroidered", func(): return create_embroidered_cloth_pbr(Color(0.05, 0.22, 0.13), Color(0.11, 0.38, 0.22), Color(0.84, 0.68, 0.28)))
			_apply_set(mat, s, Vector3(2.0, 2.0, 1), 1.15)
			mat.metallic = 0.10
			mat.roughness = 0.88
			mat.rim_enabled = true
			mat.rim = 0.42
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

	# --- Iron Man (Mark LXXXV Nano-Titanium PBR — matching Doom & Empress quality!) ---
	if char_id == "iron_man":
		if "iron_arc_cyan" in n or "iron_eye_glow" in n:
			mat.albedo_color = Color(0.81, 0.98, 1.0); mat.emission_enabled = true; mat.emission = Color(0.22, 0.91, 1.0); mat.emission_energy_multiplier = 3.2 if "eye" in n else 2.8; mat.roughness = 0.10
		elif "iron_gold" in n:
			var s := _get_cached("ironGold", func(): return create_nano_armor_pbr(Color(0.94, 0.74, 0.22), Color(0.35, 0.23, 0.05), Color(1.0, 0.91, 0.58), true))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.05); mat.metallic = 0.95; mat.roughness = 0.92; mat.clearcoat_enabled = true; mat.clearcoat = 0.94; mat.clearcoat_roughness = 0.10
		elif "iron_silver" in n:
			var s := _get_cached("ironSilver", func(): return create_nano_armor_pbr(Color(0.79, 0.84, 0.89), Color(0.24, 0.28, 0.34), Color(0.96, 0.97, 1.0), false))
			_apply_set(mat, s, Vector3(2, 2, 1), 0.95); mat.metallic = 0.96; mat.roughness = 0.85; mat.clearcoat_enabled = true; mat.clearcoat = 0.78
		elif "iron_dark_frame" in n:
			var s := _get_cached("ironDark", func(): return create_nano_armor_pbr(Color(0.19, 0.22, 0.27), Color(0.07, 0.09, 0.11), Color(0.38, 0.42, 0.49), true))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.15); mat.metallic = 0.86; mat.roughness = 1.0
		else:
			var s := _get_cached("ironCrimson", func(): return create_nano_armor_pbr(Color(0.80, 0.09, 0.12), Color(0.25, 0.03, 0.05), Color(1.0, 0.46, 0.42), true))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.05); mat.metallic = 0.92; mat.roughness = 0.90; mat.clearcoat_enabled = true; mat.clearcoat = 1.0; mat.clearcoat_roughness = 0.08
	# --- 6 Hybrid Creatures (Calibrated PBR + AO + Embroidered Cloth) ---
	elif char_id == "void_serpent":
		if "cyan_glow" in n:
			mat.albedo_color = Color(0.56, 1.0, 0.93); mat.emission_enabled = true; mat.emission = Color(0.0, 0.96, 0.83); mat.emission_energy_multiplier = 2.7; mat.roughness = 0.12
		elif "sky_accent" in n:
			mat.albedo_color = Color(0.22, 0.74, 0.97); mat.emission_enabled = true; mat.emission = Color(0.05, 0.65, 0.91); mat.emission_energy_multiplier = 1.45; mat.metallic = 0.65; mat.roughness = 0.22; mat.clearcoat_enabled = true; mat.clearcoat = 0.88
		elif "cloth" in n:
			var s := _get_cached("serpentCloth", func(): return create_embroidered_cloth_pbr(Color(0.05, 0.20, 0.25), Color(0.16, 0.84, 0.75), Color(0.0, 0.96, 0.83)))
			_apply_set(mat, s, Vector3(1, 1, 1), 1.15); mat.metallic = 0.14; mat.roughness = 0.95; mat.rim_enabled = true; mat.rim = 0.48
		elif "hex_scale" in n:
			var s := _get_cached("serpentHex", func(): return create_hex_scale_pbr(Color(0.08, 0.31, 0.39), Color(0.01, 0.07, 0.09)))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.25); mat.metallic = 0.72; mat.roughness = 0.92; mat.clearcoat_enabled = true; mat.clearcoat = 0.92
		else:
			var s := _get_cached("serpentObs", func(): return create_nano_armor_pbr(Color(0.13, 0.20, 0.27), Color(0.04, 0.07, 0.10), Color(0.33, 0.58, 0.70), true))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1); mat.metallic = 0.88; mat.roughness = 0.90; mat.clearcoat_enabled = true; mat.clearcoat = 0.78
	elif char_id == "iron_gorgon":
		if "amber_glow" in n:
			mat.albedo_color = Color(1.0, 0.88, 0.51); mat.emission_enabled = true; mat.emission = Color(1.0, 0.55, 0.0); mat.emission_energy_multiplier = 2.9; mat.roughness = 0.12
		elif "cloth" in n:
			var s := _get_cached("gorgonCloth", func(): return create_embroidered_cloth_pbr(Color(0.27, 0.15, 0.07), Color(0.61, 0.38, 0.13), Color(1.0, 0.72, 0.01)))
			_apply_set(mat, s, Vector3(1, 1, 1), 1.15); mat.metallic = 0.16; mat.roughness = 0.96; mat.rim_enabled = true; mat.rim = 0.42
		elif "chrome" in n:
			var s := _get_cached("gorgonChrome", func(): return create_nano_armor_pbr(Color(0.76, 0.81, 0.87), Color(0.27, 0.30, 0.35), Color(0.96, 0.97, 1.0), false))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.0); mat.metallic = 0.96; mat.roughness = 0.86; mat.clearcoat_enabled = true; mat.clearcoat = 0.70
		elif "steel" in n:
			var s := _get_cached("gorgonSteel", func(): return create_nano_armor_pbr(Color(0.34, 0.40, 0.49), Color(0.11, 0.13, 0.17), Color(0.61, 0.68, 0.78), false))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.2); mat.metallic = 0.92; mat.roughness = 0.95; mat.clearcoat_enabled = true; mat.clearcoat = 0.45
		else:
			var s := _get_cached("gorgonDark", func(): return create_nano_armor_pbr(Color(0.19, 0.22, 0.27), Color(0.06, 0.08, 0.10), Color(0.42, 0.47, 0.54), true))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.2); mat.metallic = 0.90; mat.roughness = 1.0
	elif char_id == "astral_stalker":
		if "magenta" in n:
			mat.albedo_color = Color(0.97, 0.70, 1.0); mat.emission_enabled = true; mat.emission = Color(0.85, 0.27, 0.94); mat.emission_energy_multiplier = 2.6; mat.roughness = 0.12
		elif "cloth" in n:
			var s := _get_cached("stalkerCloth", func(): return create_embroidered_cloth_pbr(Color(0.16, 0.06, 0.26), Color(0.49, 0.18, 0.66), Color(0.91, 0.47, 0.98)))
			_apply_set(mat, s, Vector3(1, 1, 1), 1.15); mat.metallic = 0.12; mat.roughness = 0.94; mat.rim_enabled = true; mat.rim = 0.52
		elif "violet" in n:
			var s := _get_cached("stalkerCrystal", func(): return create_crystal_pbr(Color(0.36, 0.13, 0.71), Color(0.94, 0.67, 0.99)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.25); mat.emission_enabled = true; mat.emission = Color(0.43, 0.16, 0.85); mat.emission_energy_multiplier = 0.62; mat.metallic = 0.35; mat.roughness = 0.88; mat.clearcoat_enabled = true; mat.clearcoat = 1.0
		elif "chitin" in n:
			var s := _get_cached("stalkerChitin", func(): return create_hex_scale_pbr(Color(0.20, 0.10, 0.32), Color(0.04, 0.02, 0.08)))
			_apply_set(mat, s, Vector3(3, 3, 1), 1.2); mat.metallic = 0.66; mat.roughness = 0.92; mat.clearcoat_enabled = true; mat.clearcoat = 0.86
		else:
			var s := _get_cached("stalkerObs", func(): return create_nano_armor_pbr(Color(0.16, 0.13, 0.24), Color(0.05, 0.04, 0.09), Color(0.45, 0.34, 0.64), true))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1); mat.metallic = 0.86; mat.roughness = 0.92; mat.clearcoat_enabled = true; mat.clearcoat = 0.72
	elif char_id == "magma_titan":
		if "solar_fire" in n:
			mat.albedo_color = Color(1.0, 0.91, 0.64); mat.emission_enabled = true; mat.emission = Color(1.0, 0.57, 0.0); mat.emission_energy_multiplier = 3.2; mat.roughness = 0.12
		elif "magma_core" in n:
			mat.albedo_color = Color(1.0, 0.44, 0.26); mat.emission_enabled = true; mat.emission = Color(1.0, 0.24, 0.0); mat.emission_energy_multiplier = 2.6; mat.roughness = 0.18
		elif "cloth" in n:
			var s := _get_cached("titanCloth", func(): return create_embroidered_cloth_pbr(Color(0.22, 0.09, 0.05), Color(0.55, 0.19, 0.08), Color(1.0, 0.42, 0.10)))
			_apply_set(mat, s, Vector3(1, 1, 1), 1.2); mat.metallic = 0.08; mat.roughness = 0.96; mat.rim_enabled = true; mat.rim = 0.44
		else:
			var is_obs := "obsidian" in n
			var key := "titanObs" if is_obs else "titanBasalt"
			var col := Color(0.14, 0.12, 0.13) if is_obs else Color(0.23, 0.17, 0.15)
			var s := _get_cached(key, func(): return create_basalt_pbr(col, Color(1.0, 0.33, 0.0)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.35); mat.metallic = 0.58 if is_obs else 0.20; mat.roughness = 0.72 if is_obs else 1.0
	elif char_id == "frost_mantis":
		if "white_frost" in n:
			mat.albedo_color = Color(0.90, 0.98, 1.0); mat.emission_enabled = true; mat.emission = Color(0.49, 0.83, 0.99); mat.emission_energy_multiplier = 1.9; mat.roughness = 0.14; mat.clearcoat_enabled = true; mat.clearcoat = 1.0
		elif "frost_crystal" in n:
			var s := _get_cached("mantisCrystal", func(): return create_crystal_pbr(Color(0.01, 0.52, 0.78), Color(0.88, 0.95, 1.0)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.25); mat.emission_enabled = true; mat.emission = Color(0.05, 0.65, 0.91); mat.emission_energy_multiplier = 0.78; mat.metallic = 0.34; mat.roughness = 0.86; mat.clearcoat_enabled = true; mat.clearcoat = 1.0
		elif "cloth" in n:
			var s := _get_cached("mantisCloth", func(): return create_embroidered_cloth_pbr(Color(0.09, 0.23, 0.37), Color(0.31, 0.66, 0.85), Color(0.73, 0.90, 0.99)))
			_apply_set(mat, s, Vector3(1, 1, 1), 1.15); mat.metallic = 0.14; mat.roughness = 0.92; mat.rim_enabled = true; mat.rim = 0.52
		elif "ice_alloy" in n:
			var s := _get_cached("mantisAlloy", func(): return create_nano_armor_pbr(Color(0.22, 0.45, 0.66), Color(0.07, 0.16, 0.27), Color(0.66, 0.88, 1.0), true))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1); mat.metallic = 0.86; mat.roughness = 0.90; mat.clearcoat_enabled = true; mat.clearcoat = 0.88
		else:
			var s := _get_cached("mantisSteel", func(): return create_nano_armor_pbr(Color(0.14, 0.21, 0.32), Color(0.05, 0.08, 0.13), Color(0.45, 0.60, 0.78), false))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.1); mat.metallic = 0.90; mat.roughness = 0.95; mat.clearcoat_enabled = true; mat.clearcoat = 0.58
	elif char_id == "rune_chimera":
		if "crimson_rune" in n:
			mat.albedo_color = Color(1.0, 0.58, 0.66); mat.emission_enabled = true; mat.emission = Color(0.96, 0.25, 0.37); mat.emission_energy_multiplier = 2.8; mat.roughness = 0.12
		elif "cloth" in n:
			var s := _get_cached("chimeraCloth", func(): return create_embroidered_cloth_pbr(Color(0.39, 0.07, 0.13), Color(0.72, 0.20, 0.29), Color(1.0, 0.82, 0.40)))
			_apply_set(mat, s, Vector3(1, 1, 1), 1.2); mat.metallic = 0.18; mat.roughness = 0.94; mat.rim_enabled = true; mat.rim = 0.48
		elif "gold_trim" in n:
			var s := _get_cached("chimeraGold", func(): return create_engraved_bronze_pbr(Color(0.85, 0.64, 0.25), Color(1.0, 0.89, 0.58), Color(0.42, 0.28, 0.09)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.2); mat.metallic = 0.95; mat.roughness = 0.88; mat.clearcoat_enabled = true; mat.clearcoat = 0.78
		elif "wing_membrane" in n:
			var s := _get_cached("chimeraWing", func(): return create_leather_pbr(Color(0.22, 0.07, 0.10)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.25); mat.metallic = 0.08; mat.roughness = 0.86; mat.rim_enabled = true; mat.rim = 0.38
		elif "bronze" in n:
			var s := _get_cached("chimeraBronze", func(): return create_engraved_bronze_pbr(Color(0.53, 0.31, 0.19), Color(0.85, 0.60, 0.36), Color(0.21, 0.11, 0.07)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.25); mat.metallic = 0.90; mat.roughness = 0.92; mat.clearcoat_enabled = true; mat.clearcoat = 0.52
		else:
			var s := _get_cached("chimeraObs", func(): return create_basalt_pbr(Color(0.16, 0.11, 0.12), Color(0.43, 0.10, 0.16)))
			_apply_set(mat, s, Vector3(2, 2, 1), 1.2); mat.metallic = 0.48; mat.roughness = 0.85; mat.clearcoat_enabled = true; mat.clearcoat = 0.38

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
				mat_cache[key] = build_doom_aaa_material(mname, is_clone) if char_id == "doom" else build_character_material(mname, char_id, is_clone)
			node.set_surface_override_material(s, mat_cache[key])
			count += 1
	for ch in node.get_children():
		count += _apply_recursive(ch, char_id, is_clone, mat_cache)
	return count

func build_arena_stone_material(repeat := Vector3(0.18, 0.18, 0.18)) -> StandardMaterial3D:
	var s := _get_cached("arenaStone", func(): return create_stone_pbr(Color(0.14, 0.17, 0.23), Color(0.05, 0.06, 0.09)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, repeat, 1.45)
	mat.metallic = 0.08
	mat.roughness = 0.88
	mat.ao_light_affect = 0.65
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_pillar_stone_material() -> StandardMaterial3D:
	var s := _get_cached("pillarStone", func(): return create_stone_pbr(Color(0.11, 0.13, 0.18), Color(0.04, 0.05, 0.07)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.24, 0.24, 0.24), 1.65)
	mat.metallic = 0.12
	mat.roughness = 0.84
	mat.ao_light_affect = 0.70
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_walkway_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("walkwayStone", func(): return create_stone_pbr(Color(0.20, 0.24, 0.34), Color(0.06, 0.08, 0.13)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.26, 0.26, 0.26), 1.5)
	mat.metallic = 0.26
	mat.roughness = 0.72
	mat.ao_light_affect = 0.65
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_forged_metal_material() -> StandardMaterial3D:
	var s := _get_cached("forgedMetal", func(): return create_metal_pbr(Color(0.24, 0.28, 0.35)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.32, 0.32, 0.32), 1.55)
	mat.metallic = 0.92
	mat.roughness = 0.42
	mat.clearcoat_enabled = true
	mat.clearcoat = 0.32
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_volcano_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("volcanoRock", func(): return create_volcanic_rock_pbr(Color(0.11, 0.085, 0.08), Color(1.0, 0.30, 0.02)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.42, 0.42, 0.42), 1.9)
	mat.uv1_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	mat.metallic = 0.08
	mat.roughness = 0.92
	mat.emission_enabled = true
	mat.emission = Color.BLACK
	mat.emission_operator = BaseMaterial3D.EMISSION_OP_ADD
	mat.emission_texture = s["emission"]
	mat.emission_energy_multiplier = 2.4
	return mat

func build_molten_lava_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("moltenLava", func(): return create_molten_lava_pbr())
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.16, 0.16, 0.16), 1.6)
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	mat.metallic = 0.05
	mat.roughness = 0.72
	mat.emission_enabled = true
	mat.emission = Color.BLACK
	mat.emission_operator = BaseMaterial3D.EMISSION_OP_ADD
	mat.emission_texture = s["emission"]
	mat.emission_energy_multiplier = 3.0
	return mat

# Shared GPU ShaderMaterial for Destructible Jolt Citadel Walls, Pillars, Spires, Ramps, Walkways & Rubble!
# Uses per-instance uniforms (crack_level, lava_level, freeze_level, shock_level) -> ZERO duplicate materials!
func build_destructible_arena_material(kind := "pillar") -> ShaderMaterial:
	var sh := load("res://shaders/destructible_arena.gdshader") as Shader
	var lava_s := _get_cached("moltenLava", func(): return create_molten_lava_pbr())
	var sm := ShaderMaterial.new()
	sm.shader = sh
	sm.set_shader_parameter("lava_tex", lava_s["albedo"])
	sm.set_shader_parameter("lava_emi_tex", lava_s["emission"])

	if kind == "steel":
		var ms := _get_cached("forgedMetal", func(): return create_metal_pbr(Color(0.24, 0.28, 0.35)))
		sm.set_shader_parameter("albedo_color", Color.WHITE)
		sm.set_shader_parameter("albedo_tex", ms["albedo"])
		sm.set_shader_parameter("normal_tex", ms["normal"])
		sm.set_shader_parameter("roughness_tex", ms["roughness"])
		sm.set_shader_parameter("has_ao_tex", false)
		sm.set_shader_parameter("triplanar_scale", 0.32)
		sm.set_shader_parameter("normal_scale", 1.55)
		sm.set_shader_parameter("base_roughness", 0.42)
		sm.set_shader_parameter("base_metallic", 0.92)
		sm.set_shader_parameter("base_clearcoat", 0.32)
	elif kind == "walkway":
		var ws := _get_cached("arenaStone", func(): return create_stone_pbr(Color(0.14, 0.17, 0.24), Color(0.05, 0.06, 0.10)))
		sm.set_shader_parameter("albedo_color", Color(0.62, 0.70, 0.86))
		sm.set_shader_parameter("albedo_tex", ws["albedo"])
		sm.set_shader_parameter("normal_tex", ws["normal"])
		sm.set_shader_parameter("roughness_tex", ws["roughness"])
		sm.set_shader_parameter("has_ao_tex", true)
		sm.set_shader_parameter("ao_tex", ws["ao"])
		sm.set_shader_parameter("triplanar_scale", 0.24)
		sm.set_shader_parameter("normal_scale", 1.25)
		sm.set_shader_parameter("base_roughness", 0.58)
		sm.set_shader_parameter("base_metallic", 0.30)
		sm.set_shader_parameter("base_clearcoat", 0.08)
	else:
		var ps := _get_cached("pillarStone", func(): return create_stone_pbr(Color(0.18, 0.22, 0.30), Color(0.06, 0.08, 0.12)))
		sm.set_shader_parameter("albedo_color", Color.WHITE)
		sm.set_shader_parameter("albedo_tex", ps["albedo"])
		sm.set_shader_parameter("normal_tex", ps["normal"])
		sm.set_shader_parameter("roughness_tex", ps["roughness"])
		sm.set_shader_parameter("has_ao_tex", true)
		sm.set_shader_parameter("ao_tex", ps["ao"])
		sm.set_shader_parameter("triplanar_scale", 0.28)
		sm.set_shader_parameter("normal_scale", 1.45)
		sm.set_shader_parameter("base_roughness", 0.76)
		sm.set_shader_parameter("base_metallic", 0.20)
		sm.set_shader_parameter("base_clearcoat", 0.0)
	return sm

func build_meteor_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("meteorRock", func(): return create_volcanic_rock_pbr(Color(0.13, 0.075, 0.06), Color(1.0, 0.48, 0.05)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(2.0, 2.0, 1.0), 2.1)
	mat.metallic = 0.14
	mat.roughness = 0.88
	mat.emission_enabled = true
	mat.emission = Color.BLACK
	mat.emission_operator = BaseMaterial3D.EMISSION_OP_ADD
	mat.emission_texture = s["emission"]
	mat.emission_energy_multiplier = 3.4
	return mat

func build_black_rock_armor_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("blackRockArmor", func(): return create_volcanic_rock_pbr(Color(0.06, 0.06, 0.075), Color(0.70, 0.18, 0.02)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.85, 0.85, 0.85), 2.0)
	mat.uv1_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	mat.metallic = 0.22
	mat.roughness = 0.78
	mat.emission_enabled = true
	mat.emission = Color.BLACK
	mat.emission_operator = BaseMaterial3D.EMISSION_OP_ADD
	mat.emission_texture = s["emission"]
	mat.emission_energy_multiplier = 1.25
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

func build_island_sandstone_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("islandArchStone", func(): return create_stone_pbr(Color(0.52, 0.40, 0.27), Color(0.20, 0.14, 0.09)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.24, 0.24, 0.24), 1.65)
	mat.metallic = 0.06
	mat.roughness = 0.86
	mat.ao_light_affect = 0.72
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_temple_stone_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("islandTempleStone", func(): return create_stone_pbr(Color(0.56, 0.45, 0.28), Color(0.14, 0.23, 0.11)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.22, 0.22, 0.22), 1.70)
	mat.metallic = 0.05
	mat.roughness = 0.85
	mat.ao_light_affect = 0.78
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_castle_stone_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("islandCastleStone", func(): return create_stone_pbr(Color(0.20, 0.20, 0.24), Color(0.06, 0.06, 0.08)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.20, 0.20, 0.20), 1.75)
	mat.metallic = 0.12
	mat.roughness = 0.82
	mat.ao_light_affect = 0.80
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.5
	return mat

func build_tree_bark_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("islandTreeBark", func(): return create_tree_bark_pbr())
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.45, 0.45, 0.45), 1.80)
	mat.metallic = 0.02
	mat.roughness = 0.94
	mat.ao_light_affect = 0.70
	mat.uv1_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	return mat

func build_jungle_foliage_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("islandJungleFoliage", func(): return create_jungle_foliage_pbr())
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.55, 0.55, 0.55), 1.45)
	mat.metallic = 0.0
	mat.roughness = 0.72
	mat.ao_light_affect = 0.65
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.rim_enabled = true
	mat.rim = 0.34
	mat.rim_tint = 0.55
	mat.uv1_triplanar = true
	mat.uv1_triplanar_sharpness = 3.5
	return mat

func build_timber_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("islandTreeBark", func(): return create_tree_bark_pbr())
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.38, 0.38, 0.38), 1.65)
	mat.albedo_color = Color(0.84, 0.66, 0.48)
	mat.metallic = 0.03
	mat.roughness = 0.88
	mat.ao_light_affect = 0.68
	mat.uv1_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	return mat

func build_boulder_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("t3dIslandCliff", func(): return create_volcanic_rock_pbr(Color(0.16, 0.15, 0.14), Color(0.16, 0.24, 0.12)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.32, 0.32, 0.32), 1.85)
	mat.metallic = 0.06
	mat.roughness = 0.90
	mat.ao_light_affect = 0.75
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	return mat

func build_clockwork_bronze_pbr_material() -> StandardMaterial3D:
	var s := _get_cached("clockworkBronze", func(): return create_engraved_bronze_pbr(Color(0.56, 0.39, 0.18), Color(0.88, 0.70, 0.34), Color(0.20, 0.14, 0.08)))
	var mat := StandardMaterial3D.new()
	_apply_set(mat, s, Vector3(0.32, 0.32, 0.32), 1.55)
	mat.metallic = 0.90
	mat.roughness = 0.42
	mat.clearcoat_enabled = true
	mat.clearcoat = 0.35
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_triplanar_sharpness = 4.0
	return mat

func build_island_environment() -> Environment:
	# Bright golden-tropical coastal sunset sky with crisp long-range sightlines across the 1024m island
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.11, 0.24, 0.44)
	sky_mat.sky_horizon_color = Color(0.76, 0.56, 0.38)
	sky_mat.ground_bottom_color = Color(0.05, 0.10, 0.14)
	sky_mat.ground_horizon_color = Color(0.38, 0.32, 0.28)
	sky_mat.sun_angle_max = 26.0
	sky_mat.sun_curve = 0.14
	sky_mat.energy_multiplier = 1.55

	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 0.88
	env.ambient_light_energy = 1.15
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.15
	env.glow_enabled = true
	env.glow_intensity = 0.34
	env.glow_strength = 0.76
	env.glow_bloom = 0.08
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	env.fog_enabled = true
	env.fog_light_color = Color(0.48, 0.42, 0.36)
	env.fog_density = 0.0011
	env.fog_sky_affect = 0.18
	return env
