import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import urllib.request
import xml.etree.ElementTree as ET

from game_catalog import prepare_game_snapshot
import kv3
from snapshot import load_snapshot


PROJECT = Path(__file__).resolve().parents[1]
DIST = PROJECT / "dist"
HOST = "panorama/layout/citadel_hud_hero_shop.vxml_c"
STYLE = "panorama/styles/deadlock_itembuddy"
SCRIPT = "panorama/scripts/deadlock_itembuddy"
VPK = DIST / "ItemBuddy.vpk"
MANIFEST = DIST / "build.json"
SNAPSHOT = PROJECT / "data" / "matchups.json"
UI_MODULES = ("item-resolver.js", "economy.js", "matchups.js", "ownership.js", "shop-cards.js",
              "panorama-context.js", "portraits.js", "panorama-geometry.js", "hover-placement.js",
              "tooltip-hud.js", "inline-hover.js", "shop-runtime.js", "shop-move.js", "shop-dock.js",
              "shop-format.js", "hover-advice.js", "hover.js", "shortlist-view.js", "shortlist.js", "shop.js")
MODLOCK_URL = "https://github.com/paralin/modlock/releases/download/v0.1.121/modlock-windows-amd64.exe"
MODLOCK_HASH = "d29d3156d21497af7cdeee76cdf6b06ac3bb41db2c81a4baa9cd59c4c04374f5"


def sha256(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def compiler():
    directory = Path(os.environ["LOCALAPPDATA"]) / "CounterPicks" / "tools"
    exe = directory / "modlock-v0.1.121.exe"
    if exe.is_file() and sha256(exe) == MODLOCK_HASH:
        return exe

    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        download = Path(temp) / "modlock.exe"
        print("Downloading the pinned Modlock compiler", flush=True)
        with urllib.request.urlopen(MODLOCK_URL, timeout=60) as response, download.open("wb") as file:
            while chunk := response.read(1024 * 1024):
                file.write(chunk)
        if sha256(download) != MODLOCK_HASH:
            raise ValueError("Modlock download failed the SHA-256 check")
        download.replace(exe)
    return exe


def run(tool, *arguments):
    process = subprocess.run([tool, *arguments], capture_output=True, encoding="utf-8", errors="replace")
    if process.returncode:
        raise RuntimeError(process.stderr.strip() or process.stdout.strip())
    return process.stdout


def put(root, resource, value):
    path = root / resource
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value, encoding="utf-8", newline="\n")


def read_data(tool, archive, asset):
    return json.loads(run(tool, "kv3", "--archive", archive, "--block", "DATA", asset))


def read_layout(tool, archive):
    return ET.fromstring(run(tool, "panorama", "decompile", "--archive", archive, HOST))


def signature(element):
    return element.tag, element.attrib, (element.text or "").strip(), [signature(child) for child in element]


def get_build_and_archive(install):
    install = install.resolve()
    steam_manifest = install.parents[1] / "appmanifest_1422450.acf"
    archive = install / "game" / "citadel" / "pak01_dir.vpk"
    if not archive.is_file() or not steam_manifest.is_file():
        raise ValueError(f"Could not find the Steam install and manifest for Deadlock at {install}")
    build = re.search(r'"buildid"\s+"(\d+)"', steam_manifest.read_text(encoding="utf-8"))
    if not build:
        raise ValueError("The Steam manifest has no build ID")
    return build[1], archive


def get_stock_build(stock):
    build = re.search(r"^ClientVersion=(\d+)", (stock / "steam.inf").read_text(encoding="utf-8"), re.M)
    if not build:
        raise ValueError(f"Could not find the game build in {stock / 'steam.inf'}")
    return build[1]


def host_hash(tool, archive, output):
    run(tool, "vpk", "unpack", archive, output, HOST)
    return sha256(output / HOST)


def attach_shop_layout(base):
    """Add ItemBuddy to the installed shop while preserving the stock panels."""
    shop = base.find("./CitadelHudHeroShop/Panel[@id='Shop']")
    styles = base.find("./styles")
    if shop is None or styles is None or shop.find("./Button[@id='ShopSettingsButton']") is None:
        raise ValueError("The stock shop changed. Review the ItemBuddy attachment point.")
    scripts = base.find("./scripts")
    if scripts is None:
        scripts = ET.Element("scripts")
        base.insert(list(base).index(styles) + 1, scripts)
    ET.SubElement(scripts, "include", src=f"s2r://{SCRIPT}.vjs")
    ET.SubElement(styles, "include", src=f"s2r://{STYLE}.vcss")
    shop.append(ET.parse(PROJECT / "src" / "shop-panel.xml").getroot())


def bundle_script(snapshot, debug_ui):
    # Panorama loads one script. Keep the editable modules separate and
    # package them together in dependency order.
    modules = "\n".join((PROJECT / "src" / filename).read_text(encoding="utf-8") for filename in UI_MODULES)
    config = [f"const {name} = {json.dumps(value, ensure_ascii=True, separators=(',', ':'))};"
              for name, value in (("snapshot", snapshot), ("debugUI", debug_ui))]
    return "\n".join(["(function () {", "'use strict';", *config, modules, "}());", ""])


def build(tool, game_build, archive, temp, debug_ui, stock=None):
    if not SNAPSHOT.is_file():
        raise ValueError("No matchup snapshot. Run python tools/stats.py first.")
    if stock:
        # Decompiled game files, laid out as in GameTracking-Deadlock's game/citadel folder.
        layout = stock / "pak01_dir" / (HOST.removesuffix(".vxml_c") + ".xml")
        base = ET.parse(layout).getroot()
        read_asset = lambda asset: kv3.loads((stock / "pak01_dir" / asset.removesuffix("_c")).read_text(encoding="utf-8"))
    else:
        base = read_layout(tool, archive)
        read_asset = lambda asset: read_data(tool, archive, asset)
    attach_shop_layout(base)
    source = temp / "content"
    package = temp / VPK.name
    raw = load_snapshot(SNAPSHOT)
    snapshot = prepare_game_snapshot(raw, read_asset)
    put(source, f"{SCRIPT}.js", bundle_script(snapshot, debug_ui))
    put(source, f"{STYLE}.css", (PROJECT / "src" / "shop.css").read_text(encoding="utf-8"))
    put(source, HOST.removesuffix(".vxml_c") + ".xml", ET.tostring(base, encoding="unicode"))

    run(tool, "panorama", "compile", "--addon", "deadlock_itembuddy", "-o", package, source)
    if signature(read_layout(tool, package)) != signature(base):
        raise ValueError("The compiled layout did not round-trip with the same panel structure")
    packaged_files = {line.split(maxsplit=1)[1] for line in run(tool, "vpk", "list", package).splitlines() if re.match(r"\s*\d+\s+", line)}
    if packaged_files != {HOST, f"{SCRIPT}.vjs_c", f"{STYLE}.vcss_c"}:
        raise ValueError(f"Unexpected VPK contents: {sorted(packaged_files)}")

    stock_sha256 = sha256(layout) if stock else host_hash(tool, archive, temp / "stock")
    manifest = {"build": game_build, "stock_layout": HOST, "stock_sha256": stock_sha256,
                "package_sha256": sha256(package), "stats_from": raw["from"], "stats_to": raw["to"]}
    package.replace(VPK)
    put(DIST, MANIFEST.name, json.dumps(manifest, indent=2) + "\n")
    print(f"Built {VPK} for Deadlock build {game_build}")


def verify(tool, game_build, archive, temp):
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if sha256(VPK) != manifest["package_sha256"]:
        raise ValueError("ItemBuddy.vpk differs from the build manifest. Rebuild it.")
    if manifest["build"] != game_build or manifest["stock_sha256"] != host_hash(tool, archive, temp / "stock"):
        raise ValueError("Deadlock changed since the package was built. Rebuild and retest before enabling it.")
    print(f"Verified ItemBuddy.vpk for Deadlock build {game_build}")


def main():
    parser = argparse.ArgumentParser(description="Build ItemBuddy against a local Deadlock installation")
    default_install = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Steam" / "steamapps" / "common" / "Deadlock"
    parser.add_argument("--game", type=Path, default=default_install)
    parser.add_argument("--verify", action="store_true", help="Verify the existing package against the installed game")
    parser.add_argument("--debug-ui", action="store_true", help="Log in-game hero and hover detection")
    parser.add_argument("--stock", type=Path, help="Build from GameTracking-Deadlock's game/citadel files instead of an install")
    args = parser.parse_args()
    if args.stock and args.verify:
        parser.error("--verify checks an install, so it does not work with --stock")
    try:
        game_build, archive = (get_stock_build(args.stock), None) if args.stock else get_build_and_archive(args.game)
        tool = compiler()
        DIST.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=DIST, prefix=".build-") as working:
            if args.verify:
                verify(tool, game_build, archive, Path(working))
            else:
                build(tool, game_build, archive, Path(working), args.debug_ui, args.stock)
    except (OSError, RuntimeError, ValueError, KeyError) as error:
        parser.exit(1, f"ItemBuddy: {error}\n")


if __name__ == "__main__":
    main()
