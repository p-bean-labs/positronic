#!/usr/bin/env python3
"""Pinned upstream sources, reproducible patches and isolated cherry-pick rehearsals."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "positronic/upstream"
# The fork keeps root instructions in the local workspace.
WORKSPACE_ONLY = {"AGENTS.md"}


def run(*args, cwd=ROOT, capture=True):
    result = subprocess.run(args, cwd=cwd, check=True, stdout=subprocess.PIPE if capture else None)
    return result.stdout if capture else b""


def git(*args, cwd=ROOT):
    return run("git", *args, cwd=cwd)


def read(name):
    return json.loads((CATALOG / name).read_text())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def content(path):
    return os.readlink(path).encode() if path.is_symlink() else path.read_bytes()


def mode(path):
    return "120000" if path.is_symlink() else "100755" if path.stat().st_mode & stat.S_IXUSR else "100644"


def baseline():
    audit = read("audit.json")
    mapping = {item["source"]: item["target"] for item in read("source-map.json")}
    # All source metadata is retained, including files removed by the historical fork.
    result = {}
    with tarfile.open(fileobj=io.BytesIO(git("archive", audit["upstreamBase"]))) as archive:
        for member in archive:
            if not member.isfile() and not member.issym():
                continue
            target = mapping.get(member.name, member.name)
            if target in WORKSPACE_ONLY: continue
            data = member.linkname.encode() if member.issym() else archive.extractfile(member).read()
            value = (data, "120000" if member.issym() else "100755" if member.mode & stat.S_IXUSR else "100644")
            result[target] = value
            if member.name in {"package.json", ".gitignore", ".prettierignore", ".github/TEAM_MEMBERS"}:
                result[member.name] = value
    return result


def managed():
    mapped = {item["target"] for item in read("source-map.json")}
    tracked = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").decode().split("\0")
    prefixes = ("packages/", "scripts/", "script/", "patches/")
    mapped.update(name for name in tracked if name.startswith(prefixes))
    mapped.update({"package.json", "bun.lock", ".gitignore", ".prettierignore", ".github/TEAM_MEMBERS"})
    return {name for name in mapped - WORKSPACE_ONLY if (ROOT / name).is_file() or (ROOT / name).is_symlink()}


def family(path):
    if path.startswith(("packages/opencode-core/", "packages/platform/", "packages/runtime/")) or path == "packages/core/src/file-lock.ts":
        return "core-boundary"
    if path.startswith(("packages/web/", "vendor/opencode/README")) or path.endswith((".md", ".mdx", ".png", ".svg", ".webp")):
        return "documentation-assets"
    if path.startswith("packages/positronic-"):
        if any(s in path for s in ["journal/", "memory-graphify/", "memory-explorer/"]): return "dream-memory"
        if any(s in path for s in ["schedule/", "heartbeat/", "goal/"]): return "scheduled-dispatch"
        if "policy-hierarchy/" in path: return "policy-delegation"
        if any(s in path for s in ["mcp-docker/", "skill-workshop/"]): return "mcp-skills"
        return "core-boundary"
    if path.startswith("packages/tui/") or path == "packages/plugin/src/tui.ts":
        return "branding" if any(s in path for s in ["/logo", "/attention.ts", "/util/presentation"]) else "tui-capabilities"
    if path in {
        "packages/core/src/catalog.ts",
        "packages/core/test/catalog.test.ts",
        "packages/core/test/location-layer.test.ts",
    }:
        return "model-resolution"
    if path.startswith("packages/core/"):
        if "/config/" in path: return "policy-delegation"
        if "session" in path: return "session-context"
        return "context-extension"
    if path.startswith("packages/sdk/") or "/server/" in path: return "http-sdk"
    if "agent-stats" in path: return "http-sdk"
    if "/positronic/memory/" in path or "/positronic/journal/" in path or "/dream" in path or "/memory-" in path or "/journal-" in path:
        return "dream-memory"
    if "/positronic/runtime/" in path or "/test/runtime-tools" in path:
        return "mcp-skills"
    if "/schedule/" in path or "/heartbeat/" in path or "/goal-" in path: return "scheduled-dispatch"
    if "/system-context/" in path or path.endswith("/positronic/project-context.ts"): return "context-extension"
    if "/session/" in path: return "session-context"
    if "/permission/" in path or "/config/" in path: return "policy-delegation"
    if "/tool/" in path: return "agent-tools"
    if "/mcp/" in path or "/skill/" in path or "/acp/" in path or "/plugin/" in path: return "mcp-skills"
    if "/cli/" in path or "/command/" in path or path.endswith("/src/index.ts"): return "cli-commands"
    if "/effect/" in path or path.endswith("/project/bootstrap.ts"): return "runtime-composition"
    return "build-support"


def write_file(root, name, data, filemode):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_symlink(): path.unlink()
    if filemode == "120000":
        path.symlink_to(data.decode())
        return
    path.write_bytes(data)
    path.chmod(0o755 if filemode == "100755" else 0o644)


def initialize(destination):
    destination.mkdir(parents=True, exist_ok=True)
    if any(destination.iterdir()):
        raise SystemExit("Replay destination must be empty")
    git("init", "-q", cwd=destination)
    git("config", "user.name", "Positronic upstream rehearsal", cwd=destination)
    git("config", "user.email", "rehearsal@positronic.invalid", cwd=destination)
    git("config", "core.hooksPath", "/dev/null", cwd=destination)
    git("config", "commit.gpgsign", "false", cwd=destination)
    for name, (data, filemode) in baseline().items(): write_file(destination, name, data, filemode)
    git("add", "-f", ".", cwd=destination)
    git("commit", "-qm", "Pinned upstream base with audited metadata mapping", cwd=destination)


def catalog():
    base = baseline()
    paths = managed()
    families = read("families.json")
    with tempfile.TemporaryDirectory(prefix="positronic-patch-catalog-") as temporary:
        scratch = Path(temporary)
        git("init", "-q", cwd=scratch)
        for name, (data, filemode) in base.items(): write_file(scratch, name, data, filemode)
        git("add", "-f", ".", cwd=scratch)
        base_tree = git("write-tree", cwd=scratch).decode().strip()
        for name in set(base) - paths:
            path = scratch / name
            if path.is_file() or path.is_symlink(): path.unlink()
        for name in paths: write_file(scratch, name, content(ROOT / name), mode(ROOT / name))
        git("add", "-f", ".", cwd=scratch)
        changes = [line.split("\t") for line in git("diff", "--cached", "--name-status", "--no-renames", base_tree, cwd=scratch).decode().splitlines()]
        patches = []
        for item in families:
            entries = [(status, name) for status, name in changes if family(name) == item["name"]]
            for kind, selected in [("owned", [(s, p) for s, p in entries if s == "A"]), ("upstream", [(s, p) for s, p in entries if s != "A"])]:
                if not selected: continue
                patch = git("diff", "--cached", "--binary", "--full-index", "--no-renames", base_tree, "--", *(p for _, p in selected), cwd=scratch)
                filename = f"patches/{item['id']}-{item['name']}-{kind}.patch"
                (CATALOG / filename).parent.mkdir(parents=True, exist_ok=True)
                (CATALOG / filename).write_bytes(patch)
                patches.append({"family": item["name"], "adr": item["adr"], "kind": kind, "path": filename, "sha256": digest(patch),
                                "files": [{"path": p, "status": s, "sha256": digest(content(ROOT / p)) if s != "D" else None, "mode": mode(ROOT / p) if s != "D" else None} for s, p in selected]})
        record = {"schemaVersion": 1, "upstreamRepository": "https://github.com/anomalyco/opencode.git", "upstreamBase": read("audit.json")["upstreamBase"], "archivedFork": read("audit.json")["fork"],
                  "layout": "monorepo", "reviewedAt": "2026-10-19", "reviewAfterMonths": 6, "managedPaths": sorted(paths), "patches": patches}
        (CATALOG / "patches.json").write_text(json.dumps(record, indent=2) + "\n")
        print(f"Catalog: {len(patches)} patches, {len(changes)} changed paths, {len(paths)} managed sources")


def verify():
    record = read("patches.json")
    families = {item["name"]: item for item in read("families.json")}
    seen = set()
    for patch in record["patches"]:
        if digest((CATALOG / patch["path"]).read_bytes()) != patch["sha256"]:
            raise SystemExit(f"Patch checksum mismatch: {patch['path']}")
        item = families[patch["family"]]
        if not (ROOT / item["adr"]).is_file() or not all((ROOT / p).is_file() for p in item["tests"]):
            raise SystemExit(f"Missing ADR or regression test: {item['name']}")
        for entry in patch["files"]:
            name = entry["path"]
            if name in seen: raise SystemExit(f"Path belongs to more than one patch: {name}")
            seen.add(name)
            path = ROOT / name
            if entry["status"] == "D":
                if path.exists() or path.is_symlink(): raise SystemExit(f"Deleted upstream path reappeared: {name}")
                continue
            if not (path.is_file() or path.is_symlink()) or digest(content(path)) != entry["sha256"] or mode(path) != entry["mode"]:
                raise SystemExit(f"Source differs from audited patch: {name}; regenerate catalog after review")
    # Cover unchanged incorporated sources too: removing them must fail validation.
    base = baseline()
    for name, (data, filemode) in base.items():
        if name in seen: continue
        path = ROOT / name
        if not (path.is_file() or path.is_symlink()) or content(path) != data or mode(path) != filemode:
            raise SystemExit(f"Uncatalogued change to upstream source: {name}")
    for item in read("source-map.json"):
        if item["target"] in WORKSPACE_ONLY: continue
        path = ROOT / item["target"]
        # A reviewed reversion to exact pinned upstream has no diff to catalog.
        # Its bytes AND mode were verified above; fork-only files still require
        # either their historical identity or an audited patch.
        if item["target"] not in seen and item["target"] not in base and (not (path.is_file() or path.is_symlink()) or digest(content(path)) != item["sha256"]):
            raise SystemExit(f"Historical fork file was lost or changed without a patch: {item['source']}")
    if managed() != set(record["managedPaths"]): raise SystemExit("Managed sources changed; regenerate catalog")
    tracked = set(git("ls-files", "-z").decode().split("\0"))
    missing = sorted(set(record["managedPaths"]) - tracked)
    if missing: raise SystemExit(f"Audited sources missing from Git (check inherited ignore rules): {missing}")
    for directory in (ROOT / "packages").glob("positronic-*"):
        for path in directory.rglob("*.ts"):
            if "node_modules" in path.parts: continue
            if "@opencode-ai/core/" in path.read_text(): raise SystemExit(f"Capability bypasses facade/adapters: {path}")
    for name in ["opencode-core", "platform", "runtime"]:
        package = json.loads((ROOT / "packages" / name / "package.json").read_text())
        if any(dep == "opencode" or dep.startswith("@positronic/") for dep in package.get("dependencies", {})):
            raise SystemExit(f"Reverse dependency from boundary: {name}")
    print(f"Verified {len(record['patches'])} patches, ADR/test coverage, sources and dependency boundary")


def replay(destination, commit):
    verify()
    start = time.monotonic()
    initialize(destination)
    initial = git("rev-parse", "HEAD", cwd=destination).decode().strip()
    record = read("patches.json")
    # Keep the original object available for verification inside this checkout.
    git("fetch", "--no-tags", "--depth=1", str(ROOT), record["upstreamBase"] + ":refs/positronic/upstream-base", cwd=destination)
    if commit:
        selected = git("rev-parse", f"{commit}^{{commit}}").decode().strip()
        ancestor = subprocess.run(["git", "merge-base", "--is-ancestor", selected, record["archivedFork"]], cwd=ROOT)
        if ancestor.returncode == 0: raise SystemExit("Selected commit is already integrated in the historical fork")
        git("fetch", "--no-tags", "--depth=2", record["upstreamRepository"], selected, cwd=destination)
        git("cherry-pick", selected, cwd=destination)
    for patch in record["patches"]:
        git("apply", "--index", "--3way", "--whitespace=nowarn", str(CATALOG / patch["path"]), cwd=destination)
    # Assets/tooling owned by the product accompany the upstream replay. This
    # makes the resulting checkout independently installable and testable.
    paths = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").decode().split("\0")
    for name in sorted(set(filter(None, paths)) - set(record["managedPaths"])):
        source = ROOT / name
        if name == ".gitmodules" or name.startswith("source/") or not (source.is_file() or source.is_symlink()): continue
        write_file(destination, name, content(source), mode(source))
    git("add", ".", cwd=destination)
    git("commit", "-qm", "Reapply audited Positronic patches", cwd=destination)
    if not commit:
        for name in record["managedPaths"]:
            if content(destination / name) != content(ROOT / name) or mode(destination / name) != mode(ROOT / name):
                raise SystemExit(f"Replay mismatch: {name}")
    result = {"initial": initial, "upstreamBase": record["upstreamBase"], "upstreamCommit": commit, "result": git("rev-parse", "HEAD", cwd=destination).decode().strip(),
              "patchCatalogSha256": digest((CATALOG / "patches.json").read_bytes()), "manualAdjustmentFiles": [], "conflicts": [], "replaySeconds": round(time.monotonic()-start, 3)}
    (destination.parent / (destination.name + "-replay.json")).write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ["catalog", "verify", "status"]: sub.add_parser(name)
    for name in ["replay", "sync"]:
        command = sub.add_parser(name)
        command.add_argument("--directory", type=Path, required=True)
        command.add_argument("--commit", required=name == "sync")
    args = parser.parse_args()
    if args.command == "catalog": catalog()
    if args.command == "verify": verify()
    if args.command == "status":
        data = read("patches.json")
        print(json.dumps({"layout": data["layout"], "upstreamBase": data["upstreamBase"], "archivedFork": data["archivedFork"], "patches": len(data["patches"]), "families": len(read("families.json"))}, indent=2))
    if args.command in {"replay", "sync"}: replay(args.directory.resolve(), args.commit)


if __name__ == "__main__": main()
