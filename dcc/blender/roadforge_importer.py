"""RoadForge JSON インポータ（Blender 4.x 用アドオン）

インストール: 編集 > プリファレンス > アドオン > インストール からこのファイルを選択。
使い方: ファイル > インポート > RoadForge Project (.roadforge.json)

WebUI で保存した .roadforge.json を読み込み、以下を構築します。
- 道路中心線カーブ（NURBS、標高込み。カスタムプロパティに断面情報を保持）
- 保存済みカメラ（焦点距離・位置・注視方向を再現）

メッシュ本体は WebUI から glTF (.glb) を書き出して標準インポータで取り込んでください。
カーブは Geometry Nodes やスイープの入力としてそのまま使えます。

座標系: RoadForge は Y-up / メートル。Blender は Z-up のため (x, y, z) -> (x, -z, y) に変換します。
"""

bl_info = {
    "name": "RoadForge Importer",
    "author": "RoadForge",
    "version": (0, 1, 0),
    "blender": (4, 0, 0),
    "location": "File > Import > RoadForge Project (.roadforge.json)",
    "description": "RoadForge の道路中心線カーブとカメラをインポート",
    "category": "Import-Export",
}

import json

import bpy
from bpy.props import StringProperty
from bpy_extras.io_utils import ImportHelper
from mathutils import Vector


def _yup_to_blender(x, y, z):
    return (x, -z, y)


def _get_profile(data, profile_id):
    for p in data.get("profiles", []):
        if p["id"] == profile_id:
            return p
    return None


def _import_roads(data, collection):
    for road in data.get("roads", []):
        pts = road.get("points", [])
        if len(pts) < 2:
            continue
        curve = bpy.data.curves.new(road.get("name", road["id"]), type="CURVE")
        curve.dimensions = "3D"
        spline = curve.splines.new("NURBS")
        spline.points.add(len(pts) - 1)
        for sp, p in zip(spline.points, pts):
            x, y, z = _yup_to_blender(p["x"], p.get("elev", 0.0), p["z"])
            sp.co = (x, y, z, 1.0)
        spline.use_endpoint_u = True
        spline.order_u = min(4, len(pts))

        obj = bpy.data.objects.new(road.get("name", road["id"]), curve)
        collection.objects.link(obj)

        obj["roadforge_id"] = road["id"]
        obj["roadforge_profile"] = road.get("profileId", "")
        prof = _get_profile(data, road.get("profileId", ""))
        if prof:
            obj["lane_count"] = prof["laneCount"]
            obj["lane_width"] = prof["laneWidth"]
            obj["shoulder_width"] = prof["shoulderWidth"]
            obj["sidewalk_width"] = prof["sidewalkWidth"]
            obj["curb_height"] = prof["curbHeight"]
            roadway = prof["laneCount"] * prof["laneWidth"]
            obj["total_width"] = roadway + prof["shoulderWidth"] * 2 + (
                (0.15 + prof["sidewalkWidth"]) * 2 if prof["sidewalkWidth"] > 0 else 0
            )


def _import_cameras(data, collection):
    for cam in data.get("cameras", []):
        cd = bpy.data.cameras.new(cam.get("name", cam["id"]))
        # three.js の setFocalLength はフィルムゲージ 35mm 基準
        cd.sensor_fit = "HORIZONTAL"
        cd.sensor_width = 35.0
        cd.lens = cam.get("focalLength", 35.0)

        obj = bpy.data.objects.new(cam.get("name", cam["id"]), cd)
        collection.objects.link(obj)

        pos = Vector(_yup_to_blender(*cam["position"]))
        target = Vector(_yup_to_blender(*cam["target"]))
        obj.location = pos
        direction = target - pos
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


class IMPORT_OT_roadforge(bpy.types.Operator, ImportHelper):
    """RoadForge プロジェクト (.roadforge.json) をインポート"""

    bl_idname = "import_scene.roadforge"
    bl_label = "RoadForge Project (.roadforge.json)"
    bl_options = {"REGISTER", "UNDO"}

    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={"HIDDEN"})

    def execute(self, context):
        with open(self.filepath, encoding="utf-8") as f:
            data = json.load(f)
        if data.get("schema") != "roadforge-project":
            self.report({"ERROR"}, "RoadForge のプロジェクトファイルではありません")
            return {"CANCELLED"}

        name = data.get("meta", {}).get("name", "RoadForge")
        collection = bpy.data.collections.new(name)
        context.scene.collection.children.link(collection)

        _import_roads(data, collection)
        _import_cameras(data, collection)

        self.report(
            {"INFO"},
            f"RoadForge: 道路 {len(data.get('roads', []))} 本 / カメラ {len(data.get('cameras', []))} 台を読み込みました",
        )
        return {"FINISHED"}


def menu_func_import(self, context):
    self.layout.operator(IMPORT_OT_roadforge.bl_idname)


def register():
    bpy.utils.register_class(IMPORT_OT_roadforge)
    bpy.types.TOPBAR_MT_file_import.append(menu_func_import)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(menu_func_import)
    bpy.utils.unregister_class(IMPORT_OT_roadforge)


if __name__ == "__main__":
    register()
