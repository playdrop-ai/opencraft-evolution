"""Builds all photo materials again:

  python3 -I tools/materials/build.py <photos> --scans <scans> [--work <folder>] [--at-once 3] [names]

<photos>  the folder with the 32 sets named in docs/CREDITS.md, one folder a set (or the folder that holds it under `sets`)
<scans>   the owner's own scans, scan_<n>_d.jpg and scan_<n>_n.jpg
<work>    where the finished maps go on the way, about 1.5 GB; tools/materials/work if not given, which git ignores

Runs the recipes in tiles.py and cards.py, each in a process of its own, then pack.py, which writes public/stuff and
src/render/styles/real/stuff-table.ts. With names only these are made. The same photos always give the same files.
Needs Python 3 with numpy, opencv-python and pillow, and Blender (the variable BLENDER names it if it is not in Applications). It only reads the photos and runs nothing from their folder."""
import argparse
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("photos")
p.add_argument("names", nargs="*")
p.add_argument("--scans", required=True)
p.add_argument("--work", default=os.path.join(HERE, "work"))
p.add_argument("--at-once", type=int, default=3)
o = p.parse_args()

photos = os.path.abspath(o.photos)
if os.path.isdir(os.path.join(photos, "sets")):
    photos = os.path.join(photos, "sets")
layers = json.load(open(os.path.join(HERE, "layers.json")))
jobs = [("tiles.py", n) for n in layers["tiles"]] + [("cards.py", n) for n in layers["cards"]]
unknown = set(o.names) - {n for _, n in jobs}
if unknown:
    sys.exit("no such material: " + ", ".join(sorted(unknown)))
jobs = [j for j in jobs if not o.names or j[1] in o.names]
env = {**os.environ, "MATERIALS_PHOTOS": photos, "MATERIALS_SCANS": os.path.abspath(o.scans), "MATERIALS_WORK": os.path.abspath(o.work)}


def run(script, *names):
    return subprocess.run([sys.executable, "-I", os.path.join(HERE, script), *names], env=env, capture_output=True, text=True)


failed = []
with ThreadPoolExecutor(o.at_once) as pool:
    for (script, name), r in zip(jobs, pool.map(lambda j: run(*j), jobs)):
        print(r.stdout.strip() if r.returncode == 0 else f"{name} FAILED\n{r.stderr[-1500:]}", flush=True)
        if r.returncode:
            failed.append(name)
if failed:
    sys.exit("not packed, these failed: " + ", ".join(failed))
r = run("pack.py", *o.names)
print(r.stdout.strip() or r.stderr[-1500:])
sys.exit(r.returncode)
