class_name VATBaker
extends RefCounted

# Bakes skeletal "Run" animations (including billowing running Cape/Cloak spring drape!) into
# IEEE FP16 (Image.FORMAT_RGBAH) 2D block-wrapped Vertex Animation Textures (vat_pos_tex + vat_nrm_tex)
# and a static UV2-addressed multi-surface ArrayMesh so running Champions & Doombot Clones animate
# 100% in the GPU vertex shader with ZERO CPU bone evaluation or Skeleton3D matrix skinning!

const TEX_WIDTH := 2048
const NUM_FRAMES := 12

const VAT_OPAQUE_SHADER := preload("res://shaders/vat_character.gdshader")
const VAT_ALPHA_SHADER := preload("res://shaders/vat_character_alpha.gdshader")

static var _cache: Dictionary = {} # char_id -> baked Dictionary
static var total_baked_characters := 0
static var total_baked_vertices := 0

static func get_or_bake_run(char_id: String, model_path: String, pbr: PBRLibrary, host: Node = null) -> Dictionary:
	if _cache.has(char_id):
		return _cache[char_id]
	if model_path == "" or not ResourceLoader.exists(model_path):
		return {}

	var tree_host := host
	if tree_host == null and Engine.get_main_loop() is SceneTree:
		var st_root := (Engine.get_main_loop() as SceneTree).root
		tree_host = st_root
		# If SceneTree.root is still running initial _ready() setup on its main scene, attach to an already-added child node
		if not st_root.is_node_ready() and st_root.get_child_count() > 0:
			var main_ch := st_root.get_child(st_root.get_child_count() - 1)
			tree_host = main_ch.get_child(main_ch.get_child_count() - 1) if main_ch.get_child_count() > 0 else main_ch

	var res := _bake_character_run(char_id, model_path, pbr, tree_host)
	if not res.is_empty():
		_cache[char_id] = res
		total_baked_characters += 1
		total_baked_vertices += int(res["vertex_count"])
	return res

static func create_vat_mesh_instance(baked: Dictionary, is_clone := false, phase := 0.0) -> MeshInstance3D:
	if baked.is_empty():
		return null
	var mi := MeshInstance3D.new()
	mi.name = "VATRunMesh"
	mi.mesh = baked["mesh"]
	var mats: Array = baked["clone_mats"] if is_clone else baked["opaque_mats"]
	for s in range(mini(mi.mesh.get_surface_count(), mats.size())):
		mi.set_surface_override_material(s, mats[s])
	mi.set_instance_shader_parameter("anim_speed", 1.0)
	mi.set_instance_shader_parameter("phase_offset", phase)
	mi.visible = false
	return mi

static func _bake_character_run(char_id: String, model_path: String, pbr: PBRLibrary, tree_host: Node) -> Dictionary:
	var ps := load(model_path) as PackedScene
	if ps == null:
		return {}

	# Attach temp_body inside SceneTree so AnimationPlayer resolves its root_node track paths and seeks cleanly!
	var temp_body := CharacterBody3D.new()
	temp_body.visible = false
	if tree_host != null:
		tree_host.add_child(temp_body)

	var model := ps.instantiate() as Node3D
	if model == null:
		if temp_body.get_parent() != null: temp_body.get_parent().remove_child(temp_body)
		temp_body.free()
		return {}
	temp_body.add_child(model)
	pbr.apply_character_pbr(model, char_id, false)

	var rig := CharacterRigController.new()
	temp_body.add_child(rig)
	rig.setup(temp_body, model, char_id)

	var skel := _find_skel(model)
	var anim := _find_anim(model)
	if skel == null or anim == null or not anim.has_animation("Run"):
		temp_body.free()
		return {}

	var run_anim := anim.get_animation("Run")
	var run_len := maxf(0.1, run_anim.length)

	var src_meshes: Array[MeshInstance3D] = []
	_collect_skinned_meshes(model, src_meshes)
	if src_meshes.is_empty():
		temp_body.free()
		return {}

	# 1. Extract & compact surfaces (keep 100% LOD0 on fine detail parts <= 1400 verts like face/eyes/hands;
	#    use crisp meshoptimizer LOD slice on ultra-dense fur/cloak surfaces so VAT atlas stays compact & fast!)
	var surf_records: Array[Dictionary] = []
	var total_verts := 0

	for mi in src_meshes:
		var am := mi.mesh as ArrayMesh
		var skin := mi.skin
		var bind_count := skin.get_bind_count()
		var bind_bone_idx := PackedInt32Array()
		var bind_inv_poses: Array[Transform3D] = []
		bind_bone_idx.resize(bind_count)
		for b in range(bind_count):
			var bname := skin.get_bind_name(b)
			var bi := skel.find_bone(bname) if bname != "" else skin.get_bind_bone(b)
			bind_bone_idx[b] = bi
			bind_inv_poses.append(skin.get_bind_pose(b))

		var imp := ImporterMesh.new()
		var surf_orig_mats: Array[StandardMaterial3D] = []
		var surf_mat_names: Array[String] = []
		for s in range(am.get_surface_count()):
			var arr := am.surface_get_arrays(s)
			var orig_m := am.surface_get_material(s)
			var mname: String = orig_m.resource_name if (orig_m != null and orig_m.resource_name != "") else String(mi.name)
			var std_m := mi.get_surface_override_material(s) as StandardMaterial3D
			if std_m == null:
				std_m = pbr.build_character_material(mname, char_id, false)
			surf_orig_mats.append(std_m)
			surf_mat_names.append(mname)
			imp.add_surface(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, std_m, mname, 0)

		imp.generate_lods(60.0, 25.0, [])

		for s in range(imp.get_surface_count()):
			var arr := imp.get_surface_arrays(s)
			var src_v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
			var src_n: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
			var src_t: PackedFloat32Array = arr[Mesh.ARRAY_TANGENT] if arr[Mesh.ARRAY_TANGENT] != null else PackedFloat32Array()
			var src_uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV] if arr[Mesh.ARRAY_TEX_UV] != null else PackedVector2Array()
			var src_b: PackedInt32Array = arr[Mesh.ARRAY_BONES]
			var src_w: PackedFloat32Array = arr[Mesh.ARRAY_WEIGHTS]
			var base_idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX]

			var chosen_idx := base_idx
			var lc := imp.get_surface_lod_count(s)
			if src_v.size() > 10000 and lc > 0:
				# Gentle first LOD slice ONLY on ultra-dense >10k-vertex fur/hair; keep 100% triangles on clothing/armor!
				chosen_idx = imp.get_surface_lod_indices(s, 0)

			# Compact only vertices referenced by chosen_idx and assign sequential global VAT vertex IDs!
			var remap: Dictionary = {}
			var comp_v := PackedVector3Array()
			var comp_n := PackedVector3Array()
			var comp_t := PackedFloat32Array()
			var comp_uv := PackedVector2Array()
			var comp_uv2 := PackedVector2Array()
			var comp_b := PackedInt32Array()
			var comp_w := PackedFloat32Array()
			var new_indices := PackedInt32Array()
			new_indices.resize(chosen_idx.size())

			var has_uv := src_uv.size() == src_v.size()
			var has_tan := src_t.size() == src_v.size() * 4
			var start_vid := total_verts

			for ii in range(chosen_idx.size()):
				var old_vi := chosen_idx[ii]
				var local_vi: int = remap.get(old_vi, -1)
				if local_vi == -1:
					local_vi = comp_v.size()
					remap[old_vi] = local_vi
					var g_vid := start_vid + local_vi
					var col := g_vid % TEX_WIDTH
					var block_row := (g_vid / TEX_WIDTH) * NUM_FRAMES

					comp_v.append(src_v[old_vi])
					comp_n.append(src_n[old_vi] if src_n.size() > old_vi else Vector3.UP)
					comp_uv.append(src_uv[old_vi] if has_uv else Vector2.ZERO)
					comp_uv2.append(Vector2(float(col) + 0.5, float(block_row) + 0.5))
					if has_tan:
						var to4 := old_vi * 4
						comp_t.append(src_t[to4]); comp_t.append(src_t[to4 + 1]); comp_t.append(src_t[to4 + 2]); comp_t.append(src_t[to4 + 3])
					var bo4 := old_vi * 4
					comp_b.append(src_b[bo4]); comp_b.append(src_b[bo4 + 1]); comp_b.append(src_b[bo4 + 2]); comp_b.append(src_b[bo4 + 3])
					comp_w.append(src_w[bo4]); comp_w.append(src_w[bo4 + 1]); comp_w.append(src_w[bo4 + 2]); comp_w.append(src_w[bo4 + 3])
				new_indices[ii] = local_vi

			if comp_v.is_empty() or new_indices.is_empty():
				continue

			total_verts += comp_v.size()
			surf_records.append({
				"start_vid": start_vid,
				"verts": comp_v,
				"norms": comp_n,
				"tans": comp_t,
				"uvs": comp_uv,
				"uv2s": comp_uv2,
				"bones": comp_b,
				"weights": comp_w,
				"indices": new_indices,
				"bind_bone_idx": bind_bone_idx,
				"bind_inv_poses": bind_inv_poses,
				"std_mat": surf_orig_mats[s],
				"mat_name": surf_mat_names[s]
			})

	if total_verts == 0:
		temp_body.free()
		return {}

	var num_blocks := int(ceil(float(total_verts) / float(TEX_WIDTH)))
	var tex_h := num_blocks * NUM_FRAMES
	var byte_len := TEX_WIDTH * tex_h * 8 # 4 half-floats (8 bytes) per FORMAT_RGBAH pixel
	var pos_bytes := PackedByteArray()
	var nrm_bytes := PackedByteArray()
	pos_bytes.resize(byte_len)
	nrm_bytes.resize(byte_len)

	# 2. Sample NUM_FRAMES frames of "Run" + billowing cape drape and write FP16 VAT texels!
	for f in range(NUM_FRAMES):
		var phase := float(f) / float(NUM_FRAMES)
		anim.play("Run", 0.0)
		anim.seek(phase * run_len, true)
		anim.advance(0.0)

		# Bake natural forward-sprint cape billow + leg-kick collision directly into the VAT!
		rig._ik_weight = 0.0
		rig._hip_offset = 0.0
		rig._atk_kind = ""
		rig._react_kind = ""
		rig._cape_pitch = 0.24 + sin(phase * TAU) * 0.045
		rig._cape_roll = sin(phase * TAU) * 0.025
		rig._apply_rig_modification()

		var bone_count := skel.get_bone_count()
		var bone_globals: Array[Transform3D] = []
		bone_globals.resize(bone_count)
		for bi in range(bone_count):
			bone_globals[bi] = skel.get_bone_global_pose(bi)

		for rec in surf_records:
			var b_indices: PackedInt32Array = rec["bind_bone_idx"]
			var b_invs: Array[Transform3D] = rec["bind_inv_poses"]
			var b_cnt := b_indices.size()
			var skin_mats: Array[Transform3D] = []
			skin_mats.resize(b_cnt)
			for b in range(b_cnt):
				var sbi := b_indices[b]
				skin_mats[b] = (bone_globals[sbi] * b_invs[b]) if (sbi >= 0 and sbi < bone_count) else Transform3D.IDENTITY

			var sv: PackedVector3Array = rec["verts"]
			var sn: PackedVector3Array = rec["norms"]
			var sb: PackedInt32Array = rec["bones"]
			var sw: PackedFloat32Array = rec["weights"]
			var s_vid: int = rec["start_vid"]
			var v_cnt := sv.size()

			for vi in range(v_cnt):
				var o4 := vi * 4
				var w0 := sw[o4]
				var w1 := sw[o4 + 1]
				var v := sv[vi]
				var n := sn[vi]
				var out_p: Vector3
				var out_n: Vector3

				var m0 := skin_mats[sb[o4]]
				if w1 <= 0.001:
					out_p = m0 * v
					out_n = m0.basis * n
				else:
					var w2 := sw[o4 + 2]
					var w3 := sw[o4 + 3]
					var w_sum := maxf(0.0001, w0 + w1 + w2 + w3)
					var m1 := skin_mats[sb[o4 + 1]]
					out_p = (m0 * v) * w0 + (m1 * v) * w1
					out_n = (m0.basis * n) * w0 + (m1.basis * n) * w1
					if w2 > 0.001:
						var m2 := skin_mats[sb[o4 + 2]]
						out_p += (m2 * v) * w2
						out_n += (m2.basis * n) * w2
					if w3 > 0.001:
						var m3 := skin_mats[sb[o4 + 3]]
						out_p += (m3 * v) * w3
						out_n += (m3.basis * n) * w3
					out_p /= w_sum

				out_n = out_n.normalized()
				var g_vid := s_vid + vi
				var col := g_vid % TEX_WIDTH
				var row := (g_vid / TEX_WIDTH) * NUM_FRAMES + f
				var px_off := (row * TEX_WIDTH + col) * 8

				pos_bytes.encode_half(px_off,     out_p.x)
				pos_bytes.encode_half(px_off + 2, out_p.y)
				pos_bytes.encode_half(px_off + 4, out_p.z)
				pos_bytes.encode_half(px_off + 6, 1.0)

				nrm_bytes.encode_half(px_off,     out_n.x)
				nrm_bytes.encode_half(px_off + 2, out_n.y)
				nrm_bytes.encode_half(px_off + 4, out_n.z)
				nrm_bytes.encode_half(px_off + 6, 0.0)

	var pos_img := Image.create_from_data(TEX_WIDTH, tex_h, false, Image.FORMAT_RGBAH, pos_bytes)
	var nrm_img := Image.create_from_data(TEX_WIDTH, tex_h, false, Image.FORMAT_RGBAH, nrm_bytes)
	var pos_tex := ImageTexture.create_from_image(pos_img)
	var nrm_tex := ImageTexture.create_from_image(nrm_img)
	var inv_size := Vector2(1.0 / float(TEX_WIDTH), 1.0 / float(tex_h))

	# 3. Assemble static UV2-addressed ArrayMesh (with meshoptimizer distance LODs!) + VAT PBR ShaderMaterials
	var vat_imp := ImporterMesh.new()
	var opaque_mats: Array[ShaderMaterial] = []
	var clone_mats: Array[ShaderMaterial] = []

	for rec in surf_records:
		var s_arr := []
		s_arr.resize(Mesh.ARRAY_MAX)
		s_arr[Mesh.ARRAY_VERTEX] = rec["verts"]
		s_arr[Mesh.ARRAY_NORMAL] = rec["norms"]
		if (rec["tans"] as PackedFloat32Array).size() == (rec["verts"] as PackedVector3Array).size() * 4:
			s_arr[Mesh.ARRAY_TANGENT] = rec["tans"]
		s_arr[Mesh.ARRAY_TEX_UV] = rec["uvs"]
		s_arr[Mesh.ARRAY_TEX_UV2] = rec["uv2s"]
		s_arr[Mesh.ARRAY_INDEX] = rec["indices"]

		var std_op: StandardMaterial3D = rec["std_mat"]
		var std_cl: StandardMaterial3D = pbr.build_character_material(String(rec["mat_name"]), char_id, true)
		var vat_op := _build_vat_material(std_op, pos_tex, nrm_tex, inv_size, NUM_FRAMES, run_len, false)
		var vat_cl := _build_vat_material(std_cl, pos_tex, nrm_tex, inv_size, NUM_FRAMES, run_len, false)

		opaque_mats.append(vat_op)
		clone_mats.append(vat_cl)
		vat_imp.add_surface(Mesh.PRIMITIVE_TRIANGLES, s_arr, [], {}, vat_op, String(rec["mat_name"]), 0)

	vat_imp.generate_lods(60.0, 25.0, [])
	var vat_mesh := vat_imp.get_mesh()
	# Set generously padded custom AABB so running limbs/billowing cape never clip at frustum edge
	vat_mesh.custom_aabb = AABB(Vector3(-1.4, -0.2, -1.6), Vector3(2.8, 2.9, 3.2))

	temp_body.free()
	return {
		"char_id": char_id,
		"mesh": vat_mesh,
		"pos_tex": pos_tex,
		"nrm_tex": nrm_tex,
		"tex_size": Vector2i(TEX_WIDTH, tex_h),
		"frame_count": NUM_FRAMES,
		"duration": run_len,
		"vertex_count": total_verts,
		"opaque_mats": opaque_mats,
		"clone_mats": clone_mats
	}

static func _build_vat_material(std: StandardMaterial3D, pos_tex: Texture2D, nrm_tex: Texture2D, inv_size: Vector2, frame_count: int, duration: float, force_alpha: bool) -> ShaderMaterial:
	var is_alpha := force_alpha or (std.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED)
	var sm := ShaderMaterial.new()
	sm.shader = VAT_ALPHA_SHADER if is_alpha else VAT_OPAQUE_SHADER
	sm.set_shader_parameter("vat_pos_tex", pos_tex)
	sm.set_shader_parameter("vat_nrm_tex", nrm_tex)
	sm.set_shader_parameter("vat_inv_size", inv_size)
	sm.set_shader_parameter("vat_frame_count", frame_count)
	sm.set_shader_parameter("vat_duration", duration)

	sm.set_shader_parameter("albedo_color", std.albedo_color)
	sm.set_shader_parameter("uv_scale", Vector2(std.uv1_scale.x, std.uv1_scale.y))
	if std.albedo_texture != null:
		sm.set_shader_parameter("has_albedo_tex", true)
		sm.set_shader_parameter("albedo_tex", std.albedo_texture)

	sm.set_shader_parameter("roughness_val", std.roughness)
	sm.set_shader_parameter("metallic_val", std.metallic)
	if not is_alpha:
		if std.roughness_texture != null:
			sm.set_shader_parameter("has_roughness_tex", true)
			sm.set_shader_parameter("roughness_tex", std.roughness_texture)
		if std.metallic_texture != null:
			sm.set_shader_parameter("has_metallic_tex", true)
			sm.set_shader_parameter("metallic_tex", std.metallic_texture)
		if std.normal_enabled and std.normal_texture != null:
			sm.set_shader_parameter("has_normal_tex", true)
			sm.set_shader_parameter("normal_tex", std.normal_texture)
			sm.set_shader_parameter("normal_scale", std.normal_scale)
		if std.ao_enabled and std.ao_texture != null:
			sm.set_shader_parameter("has_ao_tex", true)
			sm.set_shader_parameter("ao_tex", std.ao_texture)
		if std.clearcoat_enabled:
			sm.set_shader_parameter("clearcoat_val", std.clearcoat)
			sm.set_shader_parameter("clearcoat_rough", std.clearcoat_roughness)

	if std.emission_enabled:
		sm.set_shader_parameter("emission_color", std.emission)
		sm.set_shader_parameter("emission_energy", std.emission_energy_multiplier)
	elif std.shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED:
		sm.set_shader_parameter("emission_color", Color(std.albedo_color.r, std.albedo_color.g, std.albedo_color.b))
		sm.set_shader_parameter("emission_energy", 1.2)
	return sm

static func _find_skel(n: Node) -> Skeleton3D:
	if n is Skeleton3D: return n as Skeleton3D
	for c in n.get_children():
		var r := _find_skel(c)
		if r != null: return r
	return null

static func _find_anim(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer: return n as AnimationPlayer
	for c in n.get_children():
		var r := _find_anim(c)
		if r != null: return r
	return null

static func _collect_skinned_meshes(n: Node, out: Array[MeshInstance3D]) -> void:
	if n is MeshInstance3D:
		var mi := n as MeshInstance3D
		if mi.mesh is ArrayMesh and mi.skin != null:
			out.append(mi)
	for c in n.get_children():
		_collect_skinned_meshes(c, out)
