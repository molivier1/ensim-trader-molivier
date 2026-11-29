"""Record official portfolio values; optionally rebuild them from the public Git history."""

import argparse
from datetime import datetime, timezone
import io
import json
import math
from pathlib import Path
import subprocess

import requests


SOURCE_REPOSITORY = "https://github.com/exofri/ensim-trade-center"
SOURCE_PATH = "docs/data/leaderboard.json"
SOURCE_URL = "https://raw.githubusercontent.com/exofri/ensim-trade-center/refs/heads/main/" + SOURCE_PATH
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "docs/data/ranking_history.json"


def valid_value(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0


def timestamp_key(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("A ranking timestamp must include its timezone")
    return parsed


def parse_ranking(ranking):
    timestamp = ranking["generated_at"]
    timestamp_key(timestamp)
    participants = []
    values = {}
    for row in ranking["leaderboard"]:
        trader_id = row["id"]
        if not isinstance(trader_id, str) or not trader_id or trader_id in values or not valid_value(row["total_value"]):
            raise ValueError("Invalid or duplicate participant in official ranking")
        participants.append({"id": trader_id, "name": row.get("name") or trader_id,
                             "baseline": bool(row.get("baseline", False))})
        values[trader_id] = row["total_value"]
    return timestamp, participants, values


def merge_ranking(previous, ranking, commit=None):
    """Keep real observations for currently listed accounts, without filling gaps."""
    timestamp, participants, values = parse_ranking(ranking)
    if previous.get("latest_timestamp") and timestamp_key(timestamp) < timestamp_key(previous["latest_timestamp"]):
        return previous
    active = set(values)
    snapshots = {}
    for row in previous.get("snapshots", []):
        timestamp_key(row["timestamp"])
        observed = {key: value for key, value in row["values"].items() if key in active and valid_value(value)}
        if observed:
            snapshots[row["timestamp"]] = {**row, "values": observed}
    existing = snapshots.get(timestamp, {})
    current = {"timestamp": timestamp, "values": values}
    if commit:
        current["commit"] = commit
    elif existing.get("commit") and existing.get("values") == values:
        current["commit"] = existing["commit"]
    snapshots[timestamp] = current
    return {
        "source_repository": SOURCE_REPOSITORY,
        "source_path": SOURCE_PATH,
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "latest_timestamp": timestamp,
        "participants": participants,
        "snapshots": sorted(snapshots.values(), key=lambda row: timestamp_key(row["timestamp"])),
    }


def git_command(repository, *arguments):
    resolved = repository.resolve()
    return ["git", "-c", "safe.directory=" + resolved.as_posix(), "-C", str(resolved), *arguments]


def rebuild_from_repository(repository):
    """Read each historical ranking blob in one Git process, with its commit ID."""
    current = json.loads(subprocess.check_output(git_command(repository, "show", "HEAD:" + SOURCE_PATH)))
    _, _, active_values = parse_ranking(current)
    active = set(active_values)
    commits = subprocess.check_output(git_command(
        repository, "rev-list", "--reverse", "--first-parent", "HEAD", "--", SOURCE_PATH
    ), text=True).splitlines()
    requests_batch = "".join(f"{commit}:{SOURCE_PATH}\n" for commit in commits).encode("ascii")
    output = subprocess.run(git_command(repository, "cat-file", "--batch"), input=requests_batch,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True).stdout
    stream = io.BytesIO(output)
    snapshots = {}
    for commit in commits:
        header = stream.readline().decode("ascii").strip().split()
        if len(header) != 3 or header[1] != "blob":
            raise ValueError(f"Historical ranking missing at {commit}")
        data = stream.read(int(header[2]))
        if stream.read(1) != b"\n":
            raise ValueError("Invalid git cat-file response")
        timestamp, _, values = parse_ranking(json.loads(data))
        values = {key: value for key, value in values.items() if key in active}
        if values:
            snapshots[timestamp] = {"timestamp": timestamp, "values": values, "commit": commit}
    return merge_ranking({"snapshots": list(snapshots.values())}, current)


def write_history(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", type=Path, help="Local clone of the organizer repository, including its Git history")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    if args.repository:
        data = rebuild_from_repository(args.repository)
    else:
        response = requests.get(SOURCE_URL, timeout=(10, 20))
        response.raise_for_status()
        previous = json.loads(args.output.read_text(encoding="utf-8")) if args.output.exists() else {}
        data = merge_ranking(previous, response.json())
    write_history(args.output, data)
    print(f"Official ranking history: {len(data['snapshots'])} dates, {len(data['participants'])} current participants.")
    print(f"Coverage: {data['snapshots'][0]['timestamp']} to {data['latest_timestamp']}")


if __name__ == "__main__":
    main()
