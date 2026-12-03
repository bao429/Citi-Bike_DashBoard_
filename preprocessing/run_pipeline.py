#!/usr/bin/env python3
"""Run every preprocessing step in order, from the raw zips to the dashboard tables.

    python preprocessing/run_pipeline.py                 # uses data/raw/*.zip
    python preprocessing/run_pipeline.py --input a.zip b.zip

Steps:
  1. citibike_prep.py   clean the raw trips -> profile.md, profile.json, trips_clean.parquet, summary/stations.csv
  2. user_type_prep.py  exact duration stats -> summary/duration_stats*.csv (and checks the binned medians)
  3. hub_tables.py      dashboard tables    -> data/processed/hub/

Safe to run again: each step overwrites its own outputs and nothing needs to be edited by hand.
"""
import argparse
import glob
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def step(name, args):
    print(f"\n=== {name} ===", flush=True)
    t = time.time()
    r = subprocess.run([sys.executable, os.path.join(HERE, name)] + args, cwd=ROOT)
    if r.returncode != 0:
        sys.exit(f"\n{name} failed (exit code {r.returncode}). Fix the error above and run the pipeline again.")
    print(f"--- {name} finished in {time.time() - t:.1f} s")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", nargs="+", help="raw zip/CSV files (default: data/raw/*.zip)")
    args = ap.parse_args()

    inputs = args.input or sorted(glob.glob(os.path.join(ROOT, "data", "raw", "*.zip")))
    if not inputs:
        sys.exit("No raw files found. Download the JC trip zips into data/raw/ (see preprocessing/README.md).")
    for p in inputs:
        if not os.path.exists(p):
            sys.exit(f"Input not found: {p}")

    step("citibike_prep.py", ["--input", *inputs, "--out", os.path.join("data", "processed")])
    step("user_type_prep.py", [])
    step("hub_tables.py", [])
    print("\nAll steps done. Start the dashboard with:  python -m http.server 8000  then open "
          "http://localhost:8000/dashboard/")


if __name__ == "__main__":
    main()
