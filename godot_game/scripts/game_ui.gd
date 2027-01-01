class_name GameUI
extends CanvasLayer

# Dark emerald/violet glassmorphism UI matching src/style.css:
#  - Animated title screen overlay (mode pills, difficulty, WFC seed reroll, Mute, Library)
#  - Character Library modal with LIVE rotating 3D SubViewport previews of ALL 8 characters!
#  - In-game HUD: HP/Shield glass card, Alive/Storm pill, Sky-Drop 5s badge,
#    live Radar Minimap, 5 Signature Power cooldown cards, Action pills, crosshair,
#    damage/storm/Mirror-Dimension vignettes, floating damage numbers, & End screen!
#  - Responsive Mobile Virtual Thumbstick + Touch Action Buttons (auto-shown on touchscreens)

signal start_pressed
signal character_selected(id: String)
signal map_selected(map_id: String)
signal mode_selected(mode: String)
signal difficulty_selected(diff: String)
signal reroll_map_pressed
signal toggle_sound_pressed
signal toggle_autofire_pressed
signal signature_pressed(idx: int)
signal action_pressed(act: String)
signal action_released(act: String)
signal replay_pressed
signal lobby_pressed
signal pause_toggled
signal resume_pressed
signal quit_pressed

const COL_BG := Color(0.03, 0.04, 0.07, 0.80)
const COL_CARD := Color(0.05, 0.07, 0.13, 0.86)
const COL_BORDER := Color(1.0, 1.0, 1.0, 0.16)
const COL_DOOM := Color(0.153, 0.961, 0.518)
const COL_EMPRESS := Color(0.780, 0.490, 1.0)
const COL_GOLD := Color(1.0, 0.820, 0.400)
const COL_SHIELD := Color(0.298, 0.788, 0.941)
const COL_DANGER := Color(1.0, 0.302, 0.427)

var root: Control
var title_layer: Control
var library_modal: Control
var hud_layer: Control
var pause_modal: Control
var end_modal: Control
var touch_layer: Control

# Dynamic HUD refs
var _selected_char_lbl: Label
var _map_seed_lbl: Label
var _sound_btn: Button
var _auto_btn: Button
var _alive_lbl: Label
var _kills_lbl: Label
var _storm_lbl: Label
var _player_name_lbl: Label
var _hp_bar: ProgressBar
var _sh_bar: ProgressBar
var _hp_txt: Label
var _sh_txt: Label
var _drop_card: PanelContainer
var _drop_lbl: Label
var _banner_lbl: Label
var _banner_timer := 0.0
var _sig_btns: Array[Button] = []
var _sig_bars: Array[ProgressBar] = []
var _minimap: _RadarMinimap
var _vignette_dmg: ColorRect
var _vignette_storm: ColorRect
var _vignette_dim: ColorRect
var _cross: Label
var _hit_marker: Label
var _hit_timer := 0.0
var _charge_box: VBoxContainer
var _charge_bar: ProgressBar
var _charge_lbl: Label
var _end_title: Label
var _end_sub: Label
var _enemy_bar_layer: Control
var _enemy_bars: Array[Dictionary] = []
var _dmg_layer: Control
var _dmg_nums: Array[Dictionary] = []
var _lib_spinners: Array[Node3D] = []
var _mode_btns: Dictionary = {}
var _diff_btns: Dictionary = {}
var _map_btns: Dictionary = {}

# Touch joystick state
var touch_move := Vector2.ZERO
var _joy_active := false
var _joy_id := -1
var _joy_center := Vector2.ZERO
var _joy_knob: Control
var _joy_base: Control

var _pbr: PBRLibrary

func setup(pbr_lib: PBRLibrary, selected_id: String, mode: String, diff: String, seed_val: int, map_id := "citadel") -> void:
	_pbr = pbr_lib
	root = Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)

	_build_vignettes()
	_build_title(selected_id, mode, diff, seed_val, map_id)
	_build_hud()
	_build_touch_controls()
	_build_library_modal()
	_build_pause_modal()
	_build_end_modal()
	show_title()

func _glass_box(bg := COL_BG, border := COL_BORDER, radius := 14, bw := 1) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(bw)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = 14
	sb.content_margin_right = 14
	sb.content_margin_top = 10
	sb.content_margin_bottom = 10
	sb.shadow_color = Color(0, 0, 0, 0.45)
	sb.shadow_size = 10
	return sb

func _style_btn(btn: Button, accent := COL_DOOM, active := false, radius := 10) -> void:
	var n := _glass_box(Color(accent.r, accent.g, accent.b, 0.24) if active else COL_CARD, accent if active else COL_BORDER, radius, 2 if active else 1)
	var h := _glass_box(Color(accent.r, accent.g, accent.b, 0.34), accent, radius, 2)
	var p := _glass_box(Color(accent.r, accent.g, accent.b, 0.48), Color.WHITE, radius, 2)
	btn.add_theme_stylebox_override("normal", n)
	btn.add_theme_stylebox_override("hover", h)
	btn.add_theme_stylebox_override("pressed", p)
	btn.add_theme_stylebox_override("focus", h)
	btn.add_theme_color_override("font_color", Color.WHITE if active else Color(0.88, 0.92, 1.0))

func _build_vignettes() -> void:
	_vignette_dmg = ColorRect.new()
	_vignette_dmg.set_anchors_preset(Control.PRESET_FULL_RECT)
	_vignette_dmg.color = Color(1.0, 0.12, 0.22, 0.0)
	_vignette_dmg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_vignette_dmg)

	_vignette_storm = ColorRect.new()
	_vignette_storm.set_anchors_preset(Control.PRESET_FULL_RECT)
	_vignette_storm.color = Color(0.65, 0.18, 1.0, 0.0)
	_vignette_storm.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_vignette_storm)

	_vignette_dim = ColorRect.new()
	_vignette_dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	_vignette_dim.color = Color(0.55, 0.18, 0.95, 0.0)
	_vignette_dim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_vignette_dim)

	_enemy_bar_layer = Control.new()
	_enemy_bar_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	_enemy_bar_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_enemy_bar_layer)

	_dmg_layer = Control.new()
	_dmg_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	_dmg_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_dmg_layer)

func _build_title(selected_id: String, mode: String, diff: String, seed_val: int, map_id := "citadel") -> void:
	title_layer = Control.new()
	title_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	title_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(title_layer)

	# Top hero title over open 3D Citadel showcase
	var top_box := VBoxContainer.new()
	top_box.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top_box.offset_top = 24
	top_box.alignment = BoxContainer.ALIGNMENT_CENTER
	top_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title_layer.add_child(top_box)

	var eye := Label.new()
	eye.text = "LATVERIAN CITADEL  •  GODOT 4.8 JOLT EDITION"
	eye.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	eye.add_theme_font_size_override("font_size", 14)
	eye.add_theme_color_override("font_color", Color(0.78, 0.85, 0.98))
	top_box.add_child(eye)

	var hero_row := HBoxContainer.new()
	hero_row.alignment = BoxContainer.ALIGNMENT_CENTER
	hero_row.add_theme_constant_override("separation", 18)
	top_box.add_child(hero_row)

	var td := Label.new()
	td.text = "DOOM"
	td.add_theme_font_size_override("font_size", 56)
	td.add_theme_color_override("font_color", COL_DOOM)
	td.add_theme_color_override("font_shadow_color", Color(0.0, 0.35, 0.16, 0.8))
	td.add_theme_constant_override("shadow_offset_y", 4)
	hero_row.add_child(td)

	var tvs := Label.new()
	tvs.text = "⚔"
	tvs.add_theme_font_size_override("font_size", 38)
	tvs.add_theme_color_override("font_color", COL_GOLD)
	hero_row.add_child(tvs)

	var te := Label.new()
	te.text = "EMPRESS REIGN"
	te.add_theme_font_size_override("font_size", 56)
	te.add_theme_color_override("font_color", COL_EMPRESS)
	te.add_theme_color_override("font_shadow_color", Color(0.24, 0.05, 0.40, 0.8))
	te.add_theme_constant_override("shadow_offset_y", 4)
	hero_row.add_child(te)

	# Bottom glass command bar
	var bottom := VBoxContainer.new()
	bottom.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	bottom.offset_bottom = -24
	bottom.offset_top = -268
	bottom.alignment = BoxContainer.ALIGNMENT_END
	bottom.add_theme_constant_override("separation", 10)
	bottom.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title_layer.add_child(bottom)

	_selected_char_lbl = Label.new()
	var c := CharacterRoster.get_by_id(selected_id)
	_selected_char_lbl.text = "CHAMPION: %s  •  %s" % [c["name"], c["badge"]]
	_selected_char_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_selected_char_lbl.add_theme_font_size_override("font_size", 18)
	_selected_char_lbl.add_theme_color_override("font_color", c["accent"])
	bottom.add_child(_selected_char_lbl)

	# Arena Map Selector Row (Citadel vs Island of Time!)
	var map_row := HBoxContainer.new()
	map_row.alignment = BoxContainer.ALIGNMENT_CENTER
	map_row.add_theme_constant_override("separation", 10)
	bottom.add_child(map_row)

	for mp in [["citadel", "MAP 1: LATVERIAN CITADEL", COL_DOOM], ["island_of_time", "MAP 2: ISLAND OF TIME", COL_GOLD]]:
		var mpb := Button.new()
		mpb.text = mp[1]
		mpb.custom_minimum_size = Vector2(218, 38)
		var mid: String = mp[0]
		var mac: Color = mp[2]
		_style_btn(mpb, mac, mid == map_id)
		mpb.pressed.connect(func():
			map_selected.emit(mid)
			for k in _map_btns:
				var kc: Color = COL_GOLD if k == "island_of_time" else COL_DOOM
				_style_btn(_map_btns[k], kc, k == mid)
		)
		_map_btns[mid] = mpb
		map_row.add_child(mpb)

	# Mode + Difficulty + Tools Row
	var ctrl_row := HBoxContainer.new()
	ctrl_row.alignment = BoxContainer.ALIGNMENT_CENTER
	ctrl_row.add_theme_constant_override("separation", 8)
	bottom.add_child(ctrl_row)

	for m in [["royale", "BATTLE ROYALE (8)"], ["duel", "1v1 DUEL"], ["practice", "PRACTICE"]]:
		var mb := Button.new()
		mb.text = m[1]
		mb.custom_minimum_size = Vector2(142, 38)
		var mv: String = m[0]
		_style_btn(mb, COL_DOOM, mv == mode)
		mb.pressed.connect(func():
			mode_selected.emit(mv)
			for k in _mode_btns: _style_btn(_mode_btns[k], COL_DOOM, k == mv)
		)
		_mode_btns[mv] = mb
		ctrl_row.add_child(mb)

	for d in [["EASY", "EASY"], ["MED", "MED"], ["HARD", "HARD"]]:
		var db := Button.new()
		db.text = d[1]
		db.custom_minimum_size = Vector2(68, 38)
		var dv: String = d[0]
		_style_btn(db, COL_GOLD, dv == diff)
		db.pressed.connect(func():
			difficulty_selected.emit(dv)
			for k in _diff_btns: _style_btn(_diff_btns[k], COL_GOLD, k == dv)
		)
		_diff_btns[dv] = db
		ctrl_row.add_child(db)

	var reroll := Button.new()
	reroll.text = "NEW WFC MAP"
	reroll.custom_minimum_size = Vector2(124, 38)
	_style_btn(reroll, COL_EMPRESS, false)
	reroll.pressed.connect(func(): reroll_map_pressed.emit())
	ctrl_row.add_child(reroll)

	_sound_btn = Button.new()
	_sound_btn.text = "SFX: ON"
	_sound_btn.custom_minimum_size = Vector2(86, 38)
	_style_btn(_sound_btn, COL_SHIELD, true)
	_sound_btn.pressed.connect(func(): toggle_sound_pressed.emit())
	ctrl_row.add_child(_sound_btn)

	# Primary CTAs Row
	var cta_row := HBoxContainer.new()
	cta_row.alignment = BoxContainer.ALIGNMENT_CENTER
	cta_row.add_theme_constant_override("separation", 14)
	bottom.add_child(cta_row)

	var lib_btn := Button.new()
	var total_chars := CharacterRoster.get_all().size()
	lib_btn.text = "CHARACTER LIBRARY (%d)" % total_chars
	lib_btn.custom_minimum_size = Vector2(226, 48)
	lib_btn.add_theme_font_size_override("font_size", 16)
	_style_btn(lib_btn, COL_EMPRESS, true, 12)
	lib_btn.pressed.connect(func():
		library_modal.visible = true
		title_layer.visible = false
	)
	cta_row.add_child(lib_btn)

	var play_btn := Button.new()
	play_btn.text = "ENTER THE ARENA"
	play_btn.custom_minimum_size = Vector2(246, 52)
	play_btn.add_theme_font_size_override("font_size", 19)
	_style_btn(play_btn, COL_DOOM, true, 12)
	play_btn.pressed.connect(func(): start_pressed.emit())
	cta_row.add_child(play_btn)

	var exit_title_btn := Button.new()
	exit_title_btn.text = "EXIT"
	exit_title_btn.custom_minimum_size = Vector2(104, 48)
	exit_title_btn.add_theme_font_size_override("font_size", 15)
	_style_btn(exit_title_btn, COL_DANGER, false, 12)
	exit_title_btn.pressed.connect(func(): quit_pressed.emit())
	cta_row.add_child(exit_title_btn)

	_map_seed_lbl = Label.new()
	_map_seed_lbl.text = "WFC CITADEL SEED #%d  •  %d FIGHTERS READY" % [seed_val, CharacterRoster.get_all().size()]
	_map_seed_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_map_seed_lbl.add_theme_font_size_override("font_size", 12)
	_map_seed_lbl.add_theme_color_override("font_color", Color(0.62, 0.69, 0.84))
	bottom.add_child(_map_seed_lbl)

func _build_library_modal() -> void:
	library_modal = PanelContainer.new()
	library_modal.set_anchors_preset(Control.PRESET_FULL_RECT)
	library_modal.add_theme_stylebox_override("panel", _glass_box(Color(0.03, 0.04, 0.08, 0.94), COL_BORDER, 0, 0))
	library_modal.visible = false
	root.add_child(library_modal)

	var outer := VBoxContainer.new()
	outer.add_theme_constant_override("separation", 12)
	library_modal.add_child(outer)

	var hdr := HBoxContainer.new()
	outer.add_child(hdr)
	var htitle := Label.new()
	htitle.text = "CHARACTER LIBRARY  —  SELECT YOUR CHAMPION (%d)" % CharacterRoster.get_all().size()
	htitle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	htitle.add_theme_font_size_override("font_size", 24)
	htitle.add_theme_color_override("font_color", COL_GOLD)
	hdr.add_child(htitle)

	var close_btn := Button.new()
	close_btn.text = "CLOSE"
	close_btn.custom_minimum_size = Vector2(104, 38)
	_style_btn(close_btn, COL_DANGER, true)
	close_btn.pressed.connect(func():
		library_modal.visible = false
		title_layer.visible = true
	)
	hdr.add_child(close_btn)

	var scroll := ScrollContainer.new()
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	outer.add_child(scroll)

	var grid := GridContainer.new()
	grid.columns = 3
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.size_flags_vertical = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 12)
	scroll.add_child(grid)

	for cfg in CharacterRoster.get_all():
		var card := PanelContainer.new()
		var acc: Color = cfg["accent"]
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		card.size_flags_vertical = Control.SIZE_EXPAND_FILL
		card.add_theme_stylebox_override("panel", _glass_box(COL_CARD, Color(acc.r, acc.g, acc.b, 0.55), 14, 2))
		grid.add_child(card)

		var cv := VBoxContainer.new()
		cv.add_theme_constant_override("separation", 5)
		card.add_child(cv)

		# Live 3D body preview inside SubViewport!
		var svc := SubViewportContainer.new()
		svc.stretch = true
		svc.custom_minimum_size = Vector2(160, 140)
		svc.size_flags_vertical = Control.SIZE_EXPAND_FILL
		cv.add_child(svc)

		var vp := SubViewport.new()
		vp.own_world_3d = true
		vp.transparent_bg = true
		vp.size = Vector2i(240, 200)
		vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		svc.add_child(vp)

		var l1 := DirectionalLight3D.new()
		vp.add_child(l1)
		l1.look_at_from_position(Vector3(3, 5, 4), Vector3.ZERO, Vector3.UP)
		l1.light_energy = 2.0
		var l2 := DirectionalLight3D.new()
		vp.add_child(l2)
		l2.look_at_from_position(Vector3(-3, 2, -3), Vector3.ZERO, Vector3.UP)
		l2.light_color = acc
		l2.light_energy = 1.4

		var cam := Camera3D.new()
		cam.fov = 38.0
		vp.add_child(cam)
		cam.look_at_from_position(Vector3(0.0, 1.45, 4.4), Vector3(0.0, 1.15, 0.0), Vector3.UP)

		var pivot := Node3D.new()
		vp.add_child(pivot)
		var res := load(cfg["model_path"]) as PackedScene
		if res != null:
			var m := res.instantiate() as Node3D
			m.rotation.y = PI
			pivot.add_child(m)
			var box := _aabb(m, Transform3D.IDENTITY)
			if box.size.y > 0.01:
				var sc := 2.25 / box.size.y
				m.scale = Vector3.ONE * sc
				var sb := _aabb(m, Transform3D(Basis.from_scale(Vector3.ONE * sc), Vector3.ZERO))
				m.position.y = -sb.position.y
			if cfg["id"] in ["doom", "empress", "iron_man", "void_serpent", "iron_gorgon", "astral_stalker", "magma_titan", "frost_mantis", "rune_chimera"]:
				_pbr.apply_character_pbr(m, cfg["id"], false)
			var card_anim := _find_anim_player_recursive(m)
			if card_anim != null and card_anim.has_animation("Idle"):
				var idle_clip := card_anim.get_animation("Idle")
				if idle_clip != null:
					idle_clip.loop_mode = Animation.LOOP_LINEAR
				card_anim.play("Idle")
		_lib_spinners.append(pivot)

		var nm := Label.new()
		nm.text = cfg["name"]
		nm.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		nm.add_theme_font_size_override("font_size", 16)
		nm.add_theme_color_override("font_color", acc)
		cv.add_child(nm)

		var bg := Label.new()
		bg.text = "%s  •  HP %d  SH %d  SPD %.1f" % [cfg["badge"], int(cfg["max_hp"]), int(cfg["max_shield"]), float(cfg["move_speed"])]
		bg.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		bg.add_theme_font_size_override("font_size", 11)
		bg.add_theme_color_override("font_color", Color(0.75, 0.82, 0.94))
		cv.add_child(bg)

		var sel := Button.new()
		sel.text = "SELECT"
		sel.custom_minimum_size = Vector2(0, 32)
		_style_btn(sel, acc, true, 8)
		var cid: String = cfg["id"]
		sel.pressed.connect(func():
			character_selected.emit(cid)
			set_selected_char(cid)
			library_modal.visible = false
			title_layer.visible = true
		)
		cv.add_child(sel)

func _aabb(n: Node, xf: Transform3D) -> AABB:
	var cur := xf
	if n is Node3D: cur = xf * (n as Node3D).transform
	var out := AABB()
	var any := false
	if n is MeshInstance3D and n.mesh != null:
		out = cur * (n.mesh as Mesh).get_aabb()
		any = true
	for ch in n.get_children():
		var cb := _aabb(ch, cur)
		if cb.size.length_squared() > 0.0:
			out = out.merge(cb) if any else cb
			any = true
	return out

func _find_anim_player_recursive(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n
	for ch in n.get_children():
		var found := _find_anim_player_recursive(ch)
		if found != null:
			return found
	return null

func _build_hud() -> void:
	hud_layer = Control.new()
	hud_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(hud_layer)

	# Top-left vitals glass card
	var vit_card := PanelContainer.new()
	vit_card.position = Vector2(18, 16)
	vit_card.custom_minimum_size = Vector2(268, 102)
	vit_card.add_theme_stylebox_override("panel", _glass_box(COL_BG, COL_BORDER, 14, 1))
	hud_layer.add_child(vit_card)

	var vv := VBoxContainer.new()
	vv.add_theme_constant_override("separation", 5)
	vit_card.add_child(vv)

	var top_r := HBoxContainer.new()
	vv.add_child(top_r)
	_player_name_lbl = Label.new()
	_player_name_lbl.text = "DOCTOR DOOM"
	_player_name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_player_name_lbl.add_theme_font_size_override("font_size", 17)
	_player_name_lbl.add_theme_color_override("font_color", COL_DOOM)
	top_r.add_child(_player_name_lbl)

	_kills_lbl = Label.new()
	_kills_lbl.text = "KO: 0"
	_kills_lbl.add_theme_font_size_override("font_size", 14)
	_kills_lbl.add_theme_color_override("font_color", COL_GOLD)
	top_r.add_child(_kills_lbl)

	_hp_bar = _make_bar(COL_DOOM, 18)
	vv.add_child(_hp_bar)
	_hp_txt = Label.new()
	_hp_txt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hp_txt.add_theme_font_size_override("font_size", 11)
	_hp_bar.add_child(_hp_txt)
	_hp_txt.set_anchors_preset(Control.PRESET_FULL_RECT)

	_sh_bar = _make_bar(COL_SHIELD, 13)
	vv.add_child(_sh_bar)
	_sh_txt = Label.new()
	_sh_txt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_sh_txt.add_theme_font_size_override("font_size", 10)
	_sh_bar.add_child(_sh_txt)
	_sh_txt.set_anchors_preset(Control.PRESET_FULL_RECT)

	# Always-accessible Arena Return to Lobby / Exit button right beneath vitals card
	var arena_btns := HBoxContainer.new()
	arena_btns.position = Vector2(18, 126)
	arena_btns.add_theme_constant_override("separation", 8)
	hud_layer.add_child(arena_btns)

	var menu_btn := Button.new()
	menu_btn.text = "☰ MENU [ESC]"
	menu_btn.custom_minimum_size = Vector2(132, 34)
	menu_btn.add_theme_font_size_override("font_size", 12)
	_style_btn(menu_btn, COL_GOLD, false, 9)
	menu_btn.pressed.connect(func(): pause_toggled.emit())
	arena_btns.add_child(menu_btn)

	var lob_quick := Button.new()
	lob_quick.text = "LOBBY"
	lob_quick.custom_minimum_size = Vector2(82, 34)
	lob_quick.add_theme_font_size_override("font_size", 12)
	_style_btn(lob_quick, COL_DANGER, false, 9)
	lob_quick.pressed.connect(func(): lobby_pressed.emit())
	arena_btns.add_child(lob_quick)

	# Top-center status pill (Alive + Storm)
	var top_c := PanelContainer.new()
	top_c.set_anchors_preset(Control.PRESET_CENTER_TOP)
	top_c.position = Vector2(-152, 14)
	top_c.custom_minimum_size = Vector2(304, 42)
	top_c.add_theme_stylebox_override("panel", _glass_box(COL_BG, COL_BORDER, 20, 1))
	hud_layer.add_child(top_c)

	var tr := HBoxContainer.new()
	tr.alignment = BoxContainer.ALIGNMENT_CENTER
	tr.add_theme_constant_override("separation", 20)
	top_c.add_child(tr)

	_alive_lbl = Label.new()
	_alive_lbl.text = "ALIVE: 8"
	_alive_lbl.add_theme_font_size_override("font_size", 17)
	_alive_lbl.add_theme_color_override("font_color", COL_DOOM)
	tr.add_child(_alive_lbl)

	_storm_lbl = Label.new()
	_storm_lbl.text = "ZONE 1 • 22s"
	_storm_lbl.add_theme_font_size_override("font_size", 15)
	_storm_lbl.add_theme_color_override("font_color", COL_EMPRESS)
	tr.add_child(_storm_lbl)

	# Sky-drop 5s countdown card
	_drop_card = PanelContainer.new()
	_drop_card.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_drop_card.position = Vector2(-180, 68)
	_drop_card.custom_minimum_size = Vector2(360, 56)
	_drop_card.add_theme_stylebox_override("panel", _glass_box(Color(0.08, 0.04, 0.16, 0.88), COL_GOLD, 14, 2))
	_drop_lbl = Label.new()
	_drop_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_drop_lbl.add_theme_font_size_override("font_size", 16)
	_drop_lbl.add_theme_color_override("font_color", COL_GOLD)
	_drop_card.add_child(_drop_lbl)
	_drop_card.visible = false
	hud_layer.add_child(_drop_card)

	# Event Banner
	_banner_lbl = Label.new()
	_banner_lbl.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_banner_lbl.position = Vector2(-280, 134)
	_banner_lbl.custom_minimum_size = Vector2(560, 32)
	_banner_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_banner_lbl.add_theme_font_size_override("font_size", 19)
	_banner_lbl.add_theme_color_override("font_color", Color.WHITE)
	_banner_lbl.add_theme_color_override("font_shadow_color", Color.BLACK)
	_banner_lbl.add_theme_constant_override("shadow_offset_y", 2)
	hud_layer.add_child(_banner_lbl)

	# Top-right circular Radar Minimap
	_minimap = _RadarMinimap.new()
	_minimap.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	_minimap.position = Vector2(-168, 16)
	_minimap.custom_minimum_size = Vector2(150, 150)
	_minimap.size = Vector2(150, 150)
	hud_layer.add_child(_minimap)

	# Center Crosshair + Hit-marker + Plasma Charge HUD Meter
	_cross = Label.new()
	_cross.text = "+"
	_cross.set_anchors_preset(Control.PRESET_CENTER)
	_cross.offset_left = -24
	_cross.offset_right = 24
	_cross.offset_top = -16
	_cross.offset_bottom = 16
	_cross.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_cross.add_theme_font_size_override("font_size", 22)
	_cross.add_theme_color_override("font_color", Color(1, 1, 1, 0.80))
	hud_layer.add_child(_cross)

	_hit_marker = Label.new()
	_hit_marker.text = "✕"
	_hit_marker.set_anchors_preset(Control.PRESET_CENTER)
	_hit_marker.position = Vector2(-10, -14)
	_hit_marker.add_theme_font_size_override("font_size", 26)
	_hit_marker.add_theme_color_override("font_color", COL_GOLD)
	_hit_marker.visible = false
	hud_layer.add_child(_hit_marker)

	_charge_box = VBoxContainer.new()
	_charge_box.set_anchors_preset(Control.PRESET_CENTER)
	_charge_box.position = Vector2(-86, 22)
	_charge_box.custom_minimum_size = Vector2(172, 30)
	_charge_box.add_theme_constant_override("separation", 2)
	_charge_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_charge_box.visible = false
	hud_layer.add_child(_charge_box)

	_charge_bar = _make_bar(COL_DOOM, 7)
	_charge_bar.max_value = 1.0
	_charge_bar.value = 0.0
	_charge_box.add_child(_charge_bar)

	_charge_lbl = Label.new()
	_charge_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_charge_lbl.add_theme_font_size_override("font_size", 11)
	_charge_lbl.add_theme_color_override("font_color", COL_GOLD)
	_charge_lbl.add_theme_color_override("font_shadow_color", Color.BLACK)
	_charge_lbl.add_theme_constant_override("shadow_offset_y", 1)
	_charge_box.add_child(_charge_lbl)

	# Bottom-center 5 Signature Power Cooldown Cards + Auto-Fire pill
	var sig_bar := VBoxContainer.new()
	sig_bar.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	sig_bar.position = Vector2(-315, -96)
	sig_bar.add_theme_constant_override("separation", 6)
	sig_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_layer.add_child(sig_bar)

	var sig_row := HBoxContainer.new()
	sig_row.alignment = BoxContainer.ALIGNMENT_CENTER
	sig_row.add_theme_constant_override("separation", 8)
	sig_bar.add_child(sig_row)

	for i in range(5):
		var col_v := VBoxContainer.new()
		col_v.add_theme_constant_override("separation", 2)
		var b := Button.new()
		b.custom_minimum_size = Vector2(114, 42)
		b.add_theme_font_size_override("font_size", 13)
		_style_btn(b, COL_DOOM, false, 10)
		var idx := i
		b.pressed.connect(func(): signature_pressed.emit(idx))
		col_v.add_child(b)
		var pb := _make_bar(COL_GOLD, 5)
		pb.max_value = 1.0
		pb.value = 0.0
		col_v.add_child(pb)
		sig_row.add_child(col_v)
		_sig_btns.append(b)
		_sig_bars.append(pb)

	var hint_row := HBoxContainer.new()
	hint_row.alignment = BoxContainer.ALIGNMENT_CENTER
	hint_row.add_theme_constant_override("separation", 10)
	sig_bar.add_child(hint_row)

	var hints := Label.new()
	hints.text = "WASD MOVE • LMB FIRE • RMB/E BLAST • Q ULT • SHIFT DASH • SPACE JUMP • Z AUTO"
	hints.add_theme_font_size_override("font_size", 11)
	hints.add_theme_color_override("font_color", Color(0.75, 0.82, 0.94, 0.85))
	hint_row.add_child(hints)

	_auto_btn = Button.new()
	_auto_btn.text = "AUTO: OFF"
	_auto_btn.custom_minimum_size = Vector2(88, 24)
	_auto_btn.add_theme_font_size_override("font_size", 11)
	_style_btn(_auto_btn, COL_DOOM, false, 8)
	_auto_btn.pressed.connect(func(): toggle_autofire_pressed.emit())
	hint_row.add_child(_auto_btn)

func _build_touch_controls() -> void:
	touch_layer = Control.new()
	touch_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	touch_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	touch_layer.visible = DisplayServer.is_touchscreen_available()
	root.add_child(touch_layer)

	_joy_base = Panel.new()
	_joy_base.size = Vector2(128, 128)
	_joy_base.position = Vector2(36, -180)
	_joy_base.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	_joy_base.position = Vector2(38, -168)
	_joy_base.add_theme_stylebox_override("panel", _glass_box(Color(1, 1, 1, 0.08), Color(1, 1, 1, 0.25), 64, 2))
	touch_layer.add_child(_joy_base)

	_joy_knob = Panel.new()
	_joy_knob.size = Vector2(54, 54)
	_joy_knob.position = Vector2(37, 37)
	_joy_knob.add_theme_stylebox_override("panel", _glass_box(Color(0.15, 0.96, 0.52, 0.45), COL_DOOM, 27, 2))
	_joy_base.add_child(_joy_knob)

	var btns := [
		["FIRE", -104, -158, 78, COL_DOOM, "fire"],
		["BLAST", -196, -122, 62, COL_GOLD, "heavy"],
		["ULT", -188, -206, 60, COL_EMPRESS, "ult"],
		["DASH", -108, -242, 56, COL_SHIELD, "dash"],
		["JUMP", -94, -74, 54, Color.WHITE, "jump"]
	]
	for spec in btns:
		var tb := Button.new()
		tb.text = spec[0]
		tb.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
		tb.position = Vector2(spec[1], spec[2])
		tb.custom_minimum_size = Vector2(spec[3], spec[3])
		_style_btn(tb, spec[4], true, spec[3] / 2)
		var act: String = spec[5]
		if act == "fire" or act == "heavy":
			tb.button_down.connect(func(): action_pressed.emit(act))
			tb.button_up.connect(func(): action_released.emit(act))
		else:
			tb.pressed.connect(func(): action_pressed.emit(act))
		touch_layer.add_child(tb)

func _build_pause_modal() -> void:
	pause_modal = ColorRect.new()
	pause_modal.set_anchors_preset(Control.PRESET_FULL_RECT)
	pause_modal.color = Color(0.02, 0.03, 0.06, 0.62)
	pause_modal.visible = false
	root.add_child(pause_modal)

	var card := PanelContainer.new()
	card.set_anchors_preset(Control.PRESET_CENTER)
	card.position = Vector2(-190, -142)
	card.custom_minimum_size = Vector2(380, 284)
	card.add_theme_stylebox_override("panel", _glass_box(COL_CARD, COL_GOLD, 18, 2))
	pause_modal.add_child(card)

	var pv := VBoxContainer.new()
	pv.alignment = BoxContainer.ALIGNMENT_CENTER
	pv.add_theme_constant_override("separation", 12)
	card.add_child(pv)

	var ptitle := Label.new()
	ptitle.text = "ARENA PAUSED"
	ptitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	ptitle.add_theme_font_size_override("font_size", 28)
	ptitle.add_theme_color_override("font_color", COL_GOLD)
	pv.add_child(ptitle)

	var psub := Label.new()
	psub.text = "PRESS [ESC] TO RESUME"
	psub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	psub.add_theme_font_size_override("font_size", 12)
	psub.add_theme_color_override("font_color", Color(0.72, 0.78, 0.92))
	pv.add_child(psub)

	var resume_btn := Button.new()
	resume_btn.text = "RESUME MATCH  [ESC]"
	resume_btn.custom_minimum_size = Vector2(260, 44)
	_style_btn(resume_btn, COL_DOOM, true, 10)
	resume_btn.pressed.connect(func(): resume_pressed.emit())
	pv.add_child(resume_btn)

	var back_btn := Button.new()
	back_btn.text = "RETURN TO LOBBY"
	back_btn.custom_minimum_size = Vector2(260, 44)
	_style_btn(back_btn, COL_EMPRESS, true, 10)
	back_btn.pressed.connect(func(): lobby_pressed.emit())
	pv.add_child(back_btn)

	var quit_btn := Button.new()
	quit_btn.text = "EXIT GAME"
	quit_btn.custom_minimum_size = Vector2(260, 42)
	_style_btn(quit_btn, COL_DANGER, false, 10)
	quit_btn.pressed.connect(func(): quit_pressed.emit())
	pv.add_child(quit_btn)

func _build_end_modal() -> void:
	end_modal = PanelContainer.new()
	end_modal.set_anchors_preset(Control.PRESET_CENTER)
	end_modal.position = Vector2(-210, -110)
	end_modal.custom_minimum_size = Vector2(420, 220)
	end_modal.add_theme_stylebox_override("panel", _glass_box(COL_CARD, COL_GOLD, 18, 2))
	end_modal.visible = false
	root.add_child(end_modal)

	var ev := VBoxContainer.new()
	ev.alignment = BoxContainer.ALIGNMENT_CENTER
	ev.add_theme_constant_override("separation", 14)
	end_modal.add_child(ev)

	_end_title = Label.new()
	_end_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_end_title.add_theme_font_size_override("font_size", 32)
	_end_title.add_theme_color_override("font_color", COL_GOLD)
	ev.add_child(_end_title)

	_end_sub = Label.new()
	_end_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_end_sub.add_theme_font_size_override("font_size", 16)
	_end_sub.add_theme_color_override("font_color", Color(0.84, 0.88, 0.98))
	ev.add_child(_end_sub)

	var br := HBoxContainer.new()
	br.alignment = BoxContainer.ALIGNMENT_CENTER
	br.add_theme_constant_override("separation", 12)
	ev.add_child(br)

	var rplay := Button.new()
	rplay.text = "PLAY AGAIN"
	rplay.custom_minimum_size = Vector2(146, 42)
	_style_btn(rplay, COL_DOOM, true)
	rplay.pressed.connect(func(): replay_pressed.emit())
	br.add_child(rplay)

	var lob := Button.new()
	lob.text = "LOBBY"
	lob.custom_minimum_size = Vector2(110, 42)
	_style_btn(lob, COL_EMPRESS, false)
	lob.pressed.connect(func(): lobby_pressed.emit())
	br.add_child(lob)

	var qbtn := Button.new()
	qbtn.text = "EXIT"
	qbtn.custom_minimum_size = Vector2(96, 42)
	_style_btn(qbtn, COL_DANGER, false)
	qbtn.pressed.connect(func(): quit_pressed.emit())
	br.add_child(qbtn)

func _make_bar(col: Color, h: int) -> ProgressBar:
	var pb := ProgressBar.new()
	pb.show_percentage = false
	pb.custom_minimum_size = Vector2(0, h)
	var bg := StyleBoxFlat.new()
	bg.bg_color = Color(0.08, 0.11, 0.18, 0.9)
	bg.set_corner_radius_all(h / 2)
	var fg := StyleBoxFlat.new()
	fg.bg_color = col
	fg.set_corner_radius_all(h / 2)
	pb.add_theme_stylebox_override("background", bg)
	pb.add_theme_stylebox_override("fill", fg)
	return pb

# ---------- Public UI Updates ----------

func show_title() -> void:
	title_layer.visible = true
	hud_layer.visible = false
	pause_modal.visible = false
	end_modal.visible = false
	library_modal.visible = false

func show_hud(cfg: Dictionary) -> void:
	title_layer.visible = false
	hud_layer.visible = true
	pause_modal.visible = false
	end_modal.visible = false
	library_modal.visible = false
	_player_name_lbl.text = cfg["name"]
	_player_name_lbl.add_theme_color_override("font_color", cfg["accent"])
	var names: Array = cfg["sig_names"]
	for i in range(5):
		_sig_btns[i].text = names[i]
		_style_btn(_sig_btns[i], cfg["accent"], false, 10)

func set_paused(paused_flag: bool) -> void:
	pause_modal.visible = paused_flag

func show_end(title_txt: String, sub_txt: String, win: bool) -> void:
	end_modal.visible = true
	pause_modal.visible = false
	hud_layer.visible = false
	_end_title.text = title_txt
	_end_title.add_theme_color_override("font_color", COL_DOOM if win else COL_DANGER)
	_end_sub.text = sub_txt

func set_selected_char(id: String) -> void:
	var c := CharacterRoster.get_by_id(id)
	_selected_char_lbl.text = "CHAMPION: %s  •  %s" % [c["name"], c["badge"]]
	_selected_char_lbl.add_theme_color_override("font_color", c["accent"])

func set_map_seed(seed_val: int) -> void:
	_map_seed_lbl.text = "WFC CITADEL SEED #%d  •  %d FIGHTERS READY" % [seed_val, CharacterRoster.get_all().size()]

func set_map_info(map_id: String, seed_val: int) -> void:
	if map_id == "island_of_time":
		_map_seed_lbl.text = "ISLAND OF TIME  •  512m TERRAIN3D ADVENTURE ISLAND (EXPLORE IN PRACTICE)"
	else:
		_map_seed_lbl.text = "WFC CITADEL SEED #%d  •  %d FIGHTERS READY" % [seed_val, CharacterRoster.get_all().size()]

func set_sound_enabled(en: bool) -> void:
	_sound_btn.text = "SFX: ON" if en else "SFX: OFF"
	_style_btn(_sound_btn, COL_SHIELD, en)

func set_autofire_enabled(en: bool) -> void:
	_auto_btn.text = "AUTO: ON" if en else "AUTO: OFF"
	_style_btn(_auto_btn, COL_DOOM, en, 8)

func set_banner(txt: String, dur := 1.6) -> void:
	_banner_lbl.text = txt
	_banner_timer = dur

func set_drop_countdown(sec: int, visible_flag: bool) -> void:
	_drop_card.visible = visible_flag
	if visible_flag:
		_drop_lbl.text = "DROPPING IN %d\nLOOK AROUND  •  POWERS LOCKED" % max(1, sec)

func flash_damage(amount := 0.42) -> void:
	_vignette_dmg.color = Color(1.0, 0.12, 0.22, clampf(amount, 0.0, 0.55))

func flash_hit(crit := false) -> void:
	_hit_marker.visible = true
	_hit_marker.add_theme_color_override("font_color", COL_GOLD if crit else Color.WHITE)
	_hit_timer = 0.14

func set_reticle_locked(locked: bool, accent := COL_DOOM) -> void:
	if _cross == null: return
	_cross.text = "[+]" if locked else "+"
	_cross.add_theme_color_override("font_color", accent if locked else Color(1, 1, 1, 0.80))

func update_charge_meter(active: bool, level: float, label_txt: String, col: Color) -> void:
	if _charge_box == null: return
	_charge_box.visible = active and level > 0.02
	if not _charge_box.visible: return
	_charge_bar.value = clampf(level, 0.0, 1.0)
	var fg := _charge_bar.get_theme_stylebox("fill") as StyleBoxFlat
	if fg != null:
		fg.bg_color = COL_GOLD if level >= 0.98 else col
	var pct := int(round(clampf(level, 0.0, 1.0) * 100.0))
	_charge_lbl.text = ("MAX %s!" % label_txt) if level >= 0.98 else ("%s • %d%%" % [label_txt, pct])
	_charge_lbl.add_theme_color_override("font_color", COL_GOLD if level >= 0.98 else col)

func clear_enemy_bars() -> void:
	for b in _enemy_bars:
		(b["root"] as Control).visible = false

func _acquire_enemy_bar(idx: int) -> Dictionary:
	while _enemy_bars.size() <= idx:
		var box := VBoxContainer.new()
		box.mouse_filter = Control.MOUSE_FILTER_IGNORE
		box.add_theme_constant_override("separation", 1)
		box.custom_minimum_size = Vector2(76, 22)
		box.size = Vector2(76, 22)
		box.visible = false

		var name_lbl := Label.new()
		name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		name_lbl.add_theme_font_size_override("font_size", 10)
		name_lbl.add_theme_color_override("font_color", Color(1, 1, 1, 0.92))
		name_lbl.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.9))
		name_lbl.add_theme_constant_override("shadow_offset_y", 1)
		name_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		box.add_child(name_lbl)

		var sh_bar := _make_bar(COL_SHIELD, 4)
		sh_bar.custom_minimum_size = Vector2(76, 4)
		box.add_child(sh_bar)

		var hp_bar := _make_bar(Color(0.98, 0.24, 0.30), 6)
		hp_bar.custom_minimum_size = Vector2(76, 6)
		box.add_child(hp_bar)

		_enemy_bar_layer.add_child(box)
		_enemy_bars.append({
			"root": box,
			"name_lbl": name_lbl,
			"sh_bar": sh_bar,
			"hp_bar": hp_bar
		})
	return _enemy_bars[idx]

func update_enemy_bars(fighters: Array[Dictionary], cam: Camera3D, frustum: FrustumCuller = null) -> void:
	if _enemy_bar_layer == null or cam == null or not hud_layer.visible:
		clear_enemy_bars()
		return
	var cam_pos := cam.global_position
	var vp_size := root.size
	var used := 0
	for f in fighters:
		if bool(f["is_player"]) or not bool(f["alive"]):
			continue
		var body: Node3D = f["root"]
		if body == null or not body.visible:
			continue
		var h_sc := float((f["cfg"] as Dictionary).get("height_scale", 1.0))
		var head_pos: Vector3 = f["pos"] + Vector3(0.0, 2.95 * h_sc, 0.0)
		if cam_pos.distance_squared_to(head_pos) > 68.0 * 68.0:
			continue
		if cam.is_position_behind(head_pos):
			continue
		if frustum != null and not frustum.is_sphere_visible(head_pos, 1.4):
			continue
		var sp := cam.unproject_position(head_pos)
		if sp.x < -80.0 or sp.x > vp_size.x + 80.0 or sp.y < -40.0 or sp.y > vp_size.y + 40.0:
			continue

		var slot := _acquire_enemy_bar(used)
		used += 1
		var box: Control = slot["root"]
		var name_lbl: Label = slot["name_lbl"]
		var sh_bar: ProgressBar = slot["sh_bar"]
		var hp_bar: ProgressBar = slot["hp_bar"]

		var max_hp := maxf(1.0, float(f["max_hp"]))
		var hp := clampf(float(f["hp"]), 0.0, max_hp)
		var max_sh := maxf(0.0, float(f["max_shield"]))
		var sh := clampf(float(f["shield"]), 0.0, max_sh)

		var sensed := bool(f.get("sensed_in_ash", false))
		name_lbl.text = ("◉ %s" % String(f["name"])) if sensed else String(f["name"])
		hp_bar.max_value = max_hp
		hp_bar.value = hp
		sh_bar.visible = max_sh > 0.0 and sh > 0.0
		sh_bar.max_value = maxf(1.0, max_sh)
		sh_bar.value = sh

		var col: Color = Color(1.0, 0.42, 0.08) if sensed else (f["accent"] as Color)
		name_lbl.add_theme_color_override("font_color", col.lightened(0.28))

		box.position = Vector2(sp.x - box.size.x * 0.5, sp.y - box.size.y)
		box.visible = true

	for i in range(used, _enemy_bars.size()):
		(_enemy_bars[i]["root"] as Control).visible = false

func spawn_damage_number(screen_pos: Vector2, txt: String, col: Color, big := false) -> void:
	var l := Label.new()
	l.text = txt
	l.position = screen_pos
	l.add_theme_font_size_override("font_size", 26 if big else 19)
	l.add_theme_color_override("font_color", col)
	l.add_theme_color_override("font_shadow_color", Color.BLACK)
	l.add_theme_constant_override("shadow_offset_y", 2)
	_dmg_layer.add_child(l)
	_dmg_nums.append({"lbl": l, "life": 0.72, "max_life": 0.72})

func update_hud(player: Dictionary, alive_count: int, kills: int, arena: WFCArena, fighters: Array[Dictionary], dt: float) -> void:
	if _banner_timer > 0.0:
		_banner_timer -= dt
		if _banner_timer <= 0.0: _banner_lbl.text = ""
	if _hit_timer > 0.0:
		_hit_timer -= dt
		if _hit_timer <= 0.0: _hit_marker.visible = false

	# Smoothly spin live 3D Character Library previews when open
	if library_modal.visible:
		for sp in _lib_spinners:
			sp.rotation.y += dt * 0.65

	# Decay vignettes
	var dc := _vignette_dmg.color
	_vignette_dmg.color = Color(dc.r, dc.g, dc.b, maxf(0.0, dc.a - dt * 1.4))

	# Floating damage numbers
	for i in range(_dmg_nums.size() - 1, -1, -1):
		var d: Dictionary = _dmg_nums[i]
		d["life"] = float(d["life"]) - dt
		var lbl: Label = d["lbl"]
		if float(d["life"]) <= 0.0:
			lbl.queue_free()
			_dmg_nums.remove_at(i)
		else:
			lbl.position.y -= dt * 52.0
			lbl.modulate.a = float(d["life"]) / float(d["max_life"])

	if not hud_layer.visible or player.is_empty(): return

	_alive_lbl.text = "ALIVE: %d" % alive_count
	_kills_lbl.text = "KO: %d" % kills
	var s := arena.storm
	_storm_lbl.text = "ZONE %d • %s" % [int(s["phase"]), "SHRINKING!" if s["state"] == "shrinking" else ("%ds" % int(ceil(float(s["timer"]))))]

	_hp_bar.max_value = player["max_hp"]
	_hp_bar.value = player["hp"]
	_hp_txt.text = "%d / %d" % [int(ceil(player["hp"])), int(player["max_hp"])]

	_sh_bar.max_value = player["max_shield"]
	_sh_bar.value = player["shield"]
	_sh_txt.text = "%d / %d" % [int(ceil(player["shield"])), int(player["max_shield"])]

	var sig_cds: Array = player["sig_cds"]
	var sig_max: Array = player["sig_max_cds"]
	for i in range(5):
		var cd: float = sig_cds[i]
		var mx: float = maxf(0.1, float(sig_max[i]))
		_sig_bars[i].value = clampf(cd / mx, 0.0, 1.0)
		_sig_btns[i].modulate.a = 0.58 if cd > 0.05 else 1.0

	var in_storm := arena.is_outside_storm(player["pos"])
	_vignette_storm.color = Color(0.65, 0.18, 1.0, lerpf(_vignette_storm.color.a, 0.28 if in_storm else 0.0, dt * 6.0))
	_vignette_dim.color = Color(0.55, 0.18, 0.95, lerpf(_vignette_dim.color.a, 0.28 if float(player["dim_timer"]) > 0.0 else 0.0, dt * 6.0))

	_minimap.update_state(player, arena, fighters)

func handle_touch_input(event: InputEvent) -> void:
	if not touch_layer.visible: return
	if event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if st.pressed and st.position.x < root.size.x * 0.45 and not _joy_active:
			_joy_active = true
			_joy_id = st.index
			_joy_center = _joy_base.global_position + _joy_base.size * 0.5
		elif not st.pressed and st.index == _joy_id:
			_joy_active = false
			_joy_id = -1
			touch_move = Vector2.ZERO
			_joy_knob.position = (_joy_base.size - _joy_knob.size) * 0.5
	elif event is InputEventScreenDrag and _joy_active and (event as InputEventScreenDrag).index == _joy_id:
		var d := ((event as InputEventScreenDrag).position - _joy_center)
		var max_r := 44.0
		if d.length() > max_r: d = d.normalized() * max_r
		touch_move = d / max_r
		_joy_knob.position = (_joy_base.size - _joy_knob.size) * 0.5 + d

# ---------- Inner Circular Radar Minimap ----------

class _RadarMinimap extends Control:
	var _player: Dictionary = {}
	var _arena: WFCArena
	var _fighters: Array[Dictionary] = []

	func update_state(p: Dictionary, a: WFCArena, fs: Array[Dictionary]) -> void:
		_player = p
		_arena = a
		_fighters = fs
		queue_redraw()

	func _draw() -> void:
		if _arena == null or _player.is_empty(): return
		var c := size * 0.5
		var r := minf(size.x, size.y) * 0.48
		var sc := r / _arena.get_map_radius()

		# Dark glass radar disc + glowing border (ocean blue rim for Island of Time)
		var is_island := (_arena.active_map == "island_of_time")
		draw_circle(c, r, Color(0.03, 0.09, 0.16, 0.88) if is_island else Color(0.03, 0.05, 0.10, 0.84))
		if is_island:
			draw_circle(c, r * 0.88, Color(0.24, 0.18, 0.13, 0.72))
			draw_arc(c, r, 0.0, TAU, 48, Color(1.0, 0.78, 0.24, 0.55), 2.0)
			for pm in _arena.get_poi_markers():
				var pmp: Vector3 = pm["pos"]
				draw_circle(c + Vector2(pmp.x, pmp.z) * sc, 4.2, pm["color"])
		else:
			draw_arc(c, r, 0.0, TAU, 48, Color(0.15, 0.96, 0.52, 0.42), 2.0)

		# Storm zone circle (hidden on Practice explore)
		if float(_arena.storm["damage_per_sec"]) > 0.0:
			var st_c: Vector2 = _arena.storm["center"]
			var st_r: float = _arena.storm["radius"]
			draw_arc(c + st_c * sc, st_r * sc, 0.0, TAU, 48, Color(0.76, 0.32, 1.0, 0.85), 2.0)
			var nt_c: Vector2 = _arena.storm["target_center"]
			var nt_r: float = _arena.storm["target_radius"]
			draw_arc(c + nt_c * sc, nt_r * sc, 0.0, TAU, 40, Color(1, 1, 1, 0.40), 1.0)

		# WFC obstacles (Citadel only)
		if not is_island:
			for ob in _arena.obstacles:
				draw_circle(c + Vector2(ob.x, ob.y) * sc, maxf(1.5, ob.z * sc), Color(0.45, 0.55, 0.72, 0.45))

		# Loot blips
		for l in _arena.loot_items:
			if not l["active"]: continue
			var lp: Vector3 = l["pos"]
			draw_circle(c + Vector2(lp.x, lp.z) * sc, 2.2, l["color"])

		# Enemy fighters (respects Mirror Dimension stealth!)
		for f in _fighters:
			if not f["alive"] or f == _player or float(f["dim_timer"]) > 0.0: continue
			var fp: Vector3 = f["pos"]
			draw_circle(c + Vector2(fp.x, fp.z) * sc, 3.6, Color(1.0, 0.30, 0.43))

		# Player dot + facing chevron
		var pp: Vector3 = _player["pos"]
		var p2 := c + Vector2(pp.x, pp.z) * sc
		var yaw: float = _player["yaw"]
		var fwd := Vector2(-sin(yaw), -cos(yaw))
		draw_line(p2, p2 + fwd * 11.0, Color(0.15, 0.96, 0.52), 2.0)
		draw_circle(p2, 4.4, Color(0.15, 0.96, 0.52))
