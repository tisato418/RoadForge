"""RoadForge JSON インポータ（Houdini 20.x / Python 3 用）

使い方:
  1. Houdini の Python Source Editor（または shelf tool）に貼り付けて実行
  2. ファイル選択ダイアログで .roadforge.json を選ぶ

構築されるもの（/obj/roadforge_* 配下）:
  - 道路ごとの NURBS カーブ（標高込みの中心線）
  - プリミティブ属性: name, profile_id, lane_count, lane_width,
    shoulder_width, sidewalk_width, curb_height, total_width
  - 保存済みカメラ（焦点距離を 35mm フィルム換算で再現）

カーブは Sweep SOP / Labs Road Generator 等の入力にそのまま使えます。
座標系はどちらも Y-up / メートルのため変換不要です。
"""

import json

import hou


def import_roadforge(path=None):
    if path is None:
        path = hou.ui.selectFile(
            title="RoadForge JSON を選択",
            pattern="*.json",
            chooser_mode=hou.fileChooserMode.Read,
        )
    if not path:
        return
    path = hou.text.expandString(path)

    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if data.get("schema") != "roadforge-project":
        hou.ui.displayMessage("RoadForge のプロジェクトファイルではありません", severity=hou.severityType.Error)
        return

    profiles = {p["id"]: p for p in data.get("profiles", [])}
    name = data.get("meta", {}).get("name", "roadforge")

    obj = hou.node("/obj")
    geo = obj.createNode("geo", node_name="roadforge_" + name.replace(" ", "_"))
    py = geo.createNode("python", "roads_from_json")
    py.parm("python").set(_SOP_CODE.replace("__JSON_PATH__", path.replace("\\", "/")))
    py.setDisplayFlag(True)
    py.setRenderFlag(True)
    geo.layoutChildren()

    # カメラ
    for cam in data.get("cameras", []):
        cam_node = obj.createNode("cam", node_name="roadforge_" + cam["name"].replace(" ", "_"))
        px, py_, pz = cam["position"]
        tx, ty, tz = cam["target"]
        cam_node.parmTuple("t").set((px, py_, pz))
        # 注視方向へ向ける
        mat = hou.hmath.buildTranslate((px, py_, pz)) * hou.hmath.identityTransform()
        look = hou.Vector3((tx - px, ty - py_, tz - pz))
        rot = hou.Vector3((0, 0, -1)).matrixToRotateTo(look.normalized())
        cam_node.parmTuple("r").set(rot.extractRotates())
        cam_node.parm("focal").set(cam.get("focalLength", 35.0))
        cam_node.parm("aperture").set(35.0)  # three.js の filmGauge=35mm に合わせる

    hou.ui.displayMessage(
        "RoadForge: 道路 %d 本 / カメラ %d 台を読み込みました"
        % (len(data.get("roads", [])), len(data.get("cameras", [])))
    )


_SOP_CODE = '''
import json

node = hou.pwd()
geo = node.geometry()

with open("__JSON_PATH__", encoding="utf-8") as f:
    data = json.load(f)

profiles = {p["id"]: p for p in data.get("profiles", [])}

geo.addAttrib(hou.attribType.Prim, "name", "")
geo.addAttrib(hou.attribType.Prim, "profile_id", "")
geo.addAttrib(hou.attribType.Prim, "lane_count", 0)
geo.addAttrib(hou.attribType.Prim, "lane_width", 0.0)
geo.addAttrib(hou.attribType.Prim, "shoulder_width", 0.0)
geo.addAttrib(hou.attribType.Prim, "sidewalk_width", 0.0)
geo.addAttrib(hou.attribType.Prim, "curb_height", 0.0)
geo.addAttrib(hou.attribType.Prim, "total_width", 0.0)

for road in data.get("roads", []):
    pts = road.get("points", [])
    if len(pts) < 2:
        continue
    curve = geo.createNURBSCurve(len(pts), order=min(4, len(pts)))
    for vtx, p in zip(curve.vertices(), pts):
        vtx.point().setPosition((p["x"], p.get("elev", 0.0), p["z"]))
    curve.setAttribValue("name", road.get("name", road["id"]))
    curve.setAttribValue("profile_id", road.get("profileId", ""))
    prof = profiles.get(road.get("profileId"))
    if prof:
        curve.setAttribValue("lane_count", prof["laneCount"])
        curve.setAttribValue("lane_width", prof["laneWidth"])
        curve.setAttribValue("shoulder_width", prof["shoulderWidth"])
        curve.setAttribValue("sidewalk_width", prof["sidewalkWidth"])
        curve.setAttribValue("curb_height", prof["curbHeight"])
        roadway = prof["laneCount"] * prof["laneWidth"]
        total = roadway + prof["shoulderWidth"] * 2
        if prof["sidewalkWidth"] > 0:
            total += (0.15 + prof["sidewalkWidth"]) * 2
        curve.setAttribValue("total_width", total)
'''


if __name__ == "__main__":
    import_roadforge()
