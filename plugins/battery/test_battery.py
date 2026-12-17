import importlib.util
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "server"))
os.environ["DASHHUB_DATA"] = tempfile.mkdtemp()
spec = importlib.util.spec_from_file_location("battery_plugin", HERE / "plugin.py")
battery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(battery)

# Power sources as macOS lists them: the internal battery, then each accessory that reports a level.
SOURCES = [
    {"Name": "InternalBattery-0", "Type": "InternalBattery", "Transport Type": "Internal", "Current Capacity": 100, "Max Capacity": 100, "Is Charging": False},
    {"Name": "MX Keys Mini B", "Type": "Accessory Source", "Transport Type": "Bluetooth LE", "Current Capacity": 85, "Max Capacity": 100,
     "Accessory Category": "Keyboard", "Vendor ID": 0x46D},
    {"Name": "Flow2-84@Lofree", "Type": "Accessory Source", "Transport Type": "Bluetooth LE", "Current Capacity": 68, "Max Capacity": 100,
     "Accessory Category": "Keyboard"},
]

found = battery.accessory_batteries(SOURCES)
assert [(d["name"], d["level"], d["kind"], d["source"], d["charging"]) for d in found] == [
    ("MX Keys Mini B", 85, "keyboard", "Bluetooth", False),
    ("Flow2-84@Lofree", 68, "keyboard", "Bluetooth", False),
], found

# The internal battery is read elsewhere, Apple's own devices too (they would show up twice), and odd entries are skipped.
more = battery.accessory_batteries([
    SOURCES[0],
    {"Name": "Magic Mouse", "Type": "Accessory Source", "Current Capacity": 40, "Max Capacity": 100, "Accessory Category": "Mouse", "Vendor ID": 0x4C},
    {"Name": "Magic Trackpad", "Type": "Accessory Source", "Current Capacity": 40, "Max Capacity": 100, "Vendor ID": 0x5AC},
    {"Name": "", "Type": "Accessory Source", "Current Capacity": 50, "Max Capacity": 100},
    {"Name": "No level", "Type": "Accessory Source", "Max Capacity": 100},
    {"Name": "Broken", "Type": "Accessory Source", "Current Capacity": 50, "Max Capacity": 0},
    {"Name": "Odd", "Type": "Accessory Source", "Current Capacity": True, "Max Capacity": 100},
    "not a dict",
    None,
])
assert more == [], more

# A level out of a different scale becomes a percentage, kept between 0 and 100; a category macOS adds later falls back to the name.
scaled = battery.accessory_batteries([
    {"Name": "Half", "Type": "Accessory Source", "Current Capacity": 5, "Max Capacity": 10, "Accessory Category": "Headset"},
    {"Name": "Over", "Type": "Accessory Source", "Current Capacity": 120, "Max Capacity": 100, "Accessory Category": "Pen"},
])
assert [(d["name"], d["level"], d.get("kind")) for d in scaled] == [("Half", 50, "headphones"), ("Over", 100, None)], scaled


def make(**config):
    plugin = battery.Battery.__new__(battery.Battery)
    plugin.config = {"low": 15, **config}
    plugin.warned = set()
    plugin.notify = lambda *args: None
    plugin.t = lambda key, **kw: key
    plugin.host = SimpleNamespace(state={})
    return plugin


# What the editor's "Devices to show" list offers: every device found, now the keyboards too, each with the right icon
# (the name "MX Keys" alone would read as a mouse).
plugin = make()
out = plugin._publish([{"name": "MacBook", "level": 100, "charging": True, "source": "macOS"}, *found])
assert out["names"] == ["Flow2-84@Lofree", "MX Keys Mini B", "MacBook"], out["names"]
icons = {d["name"]: d["icon"] for d in out["list"]}
assert icons["MX Keys Mini B"] == "keyboard" and icons["Flow2-84@Lofree"] == "keyboard", icons

# Choosing devices in the extension's settings narrows the list to them.
out = make(shown=["MX Keys Mini B"])._publish([{"name": "MacBook", "level": 100, "charging": True, "source": "macOS"}, *found])
assert [d["name"] for d in out["list"]] == ["MX Keys Mini B"], out["list"]

# On a Mac, the real call to the system must answer with a list, and never hold on to what it asks for.
if sys.platform == "darwin":
    import resource

    live = battery.macos_accessories()
    assert isinstance(live, list) and all({"name", "level", "charging", "source"} <= set(d) for d in live), live
    start = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    for _ in range(300):
        battery.macos_accessories()
    grown = (resource.getrusage(resource.RUSAGE_SELF).ru_maxrss - start) / 1e6
    assert grown < 8, f"{grown:.1f} MB more after 300 reads"

print("battery: ok")
