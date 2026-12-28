"""deploy/whole.py: a deploy stops when a file of the map is missing or cut."""

import importlib.util
import struct
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("deploy_whole", ROOT / "deploy" / "whole.py")
whole = importlib.util.module_from_spec(spec)
spec.loader.exec_module(whole)


def archive(path: Path, data: int = 40) -> Path:
    """A PMTiles v3 header with its four sections one after the other, and as many bytes."""
    sizes, at, sections = (10, 5, 0, data), 127, []
    for n in sizes:
        sections += [at, n]
        at += n
    path.write_bytes((b"PMTiles\x03" + struct.pack("<8Q", *sections)).ljust(at, b"\0"))
    return path


@pytest.fixture
def files(tmp_path):
    for name in whole.TILES:
        archive(tmp_path / name)
    for name in whole.TABLES:
        (tmp_path / name).write_text("{}")
    return tmp_path, archive(tmp_path / "basemap.pmtiles", 90)


def test_a_whole_map_is_sent(files):
    assert whole.wrong(*files) == []


@pytest.mark.parametrize("name", [*whole.TILES, *whole.TABLES, "basemap.pmtiles"])
def test_a_missing_or_empty_file_stops_it(files, name):
    (files[0] / name).write_bytes(b"")
    assert whole.wrong(*files) == [f"missing {files[0] / name}"]
    (files[0] / name).unlink()
    assert whole.wrong(*files) == [f"missing {files[0] / name}"]


def test_an_archive_cut_by_an_interrupted_copy_stops_it(files):
    streets = files[0] / "streets.pmtiles"
    streets.write_bytes(streets.read_bytes()[:-1])
    assert whole.wrong(*files) == [f"not whole {streets}: 181 bytes, its header says 182"]
    streets.write_bytes(b"PMTiles")
    assert whole.wrong(*files) == [f"not whole {streets}: 7 bytes, its header says None"]


def test_the_list_is_what_the_build_writes_and_the_deploy_asks_first():
    built = (ROOT / "pipeline" / "lacarte" / "tiles.py").read_text()
    assert all(f'out / "{n}"' in built for n in (*whole.TILES, *whole.TABLES))
    text = (ROOT / "deploy" / "deploy.sh").read_text()
    ask = 'uv run python deploy/whole.py "data/build/$REGION/tiles" "data/basemap/$REGION.pmtiles"'
    assert text.index(ask) < text.index("npm --prefix web run build") < text.index("rsync -azL")
