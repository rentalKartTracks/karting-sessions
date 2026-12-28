import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import generate_list as index


class SessionWeather(unittest.TestCase):
    def test_only_new_outdoor_track_days_need_a_lookup(self):
        weather = dict(temp_max=10, temp_min=0, wind_kmh=1, rain_mm=0, condition="Clear")
        row = dict(track={"name": "Plytinės Kartodromas"}, session_date="2026-10-04", weather=weather)
        with tempfile.TemporaryDirectory() as folder, patch.object(index, "fetch_weather") as fetch:
            path = Path(folder) / "session.json"
            path.write_text(json.dumps({"sessions": [row]}))
            with patch.object(index, "OUTPUT_FILE", path):
                cache = index.previous_weather()

            def process(track, date):
                path.write_text(json.dumps(dict(session_id="test", track={"name": track}, session_date=date)))
                return index.process_session_file(path, cache)["weather"]

            self.assertEqual(process("Plytinės Kartodromas", "2026-10-04"), weather)
            fetch.assert_not_called()
            fetch.return_value = None
            self.assertIsNone(process("Plytinės Kartodromas", "2026-10-05"))
            self.assertIsNone(process("Plytinės Kartodromas", "2026-10-05"))
            fetch.assert_called_once()
            fetch.return_value = dict(temp_max=8, temp_min=1, wind_kmh=2, rain_mm=0, wmo_code=0)
            self.assertEqual(process("Speedway", "2026-10-04")["temp_max"], 8)
            self.assertEqual(process("Speedway", "2026-10-04")["temp_max"], 8)
            self.assertEqual(fetch.call_count, 2)
