import unittest
from exercise_catalog import image_frames, resolve_alias, validate


class CatalogTests(unittest.TestCase):
    def test_dataset(self):
        self.assertEqual(validate()["entries"], 42)

    def test_aliases_fail_closed(self):
        self.assertEqual(resolve_alias(1, {"1": 2, "2": 3}, {3: {}}), 3)
        with self.assertRaises(ValueError):
            resolve_alias(1, {"1": 2, "2": 1}, {})
        with self.assertRaises(ValueError):
            resolve_alias(1, {"1": 3}, {})

    def test_source_frame_shapes_and_exact_path(self):
        self.assertEqual(image_frames({"start": "exercise/1/start.webp", "end": "exercise/1/end.webp"}),
                         [("start", "exercise/1/start.webp"), ("end", "exercise/1/end.webp")])
        self.assertEqual(image_frames({"single": "exercise/1/single.webp"})[0][0], "single")
        self.assertEqual([x[0] for x in image_frames({"steps": ["exercise/1/a.webp", "exercise/1/b.webp"]})], ["step-1", "step-2"])
        with self.assertRaises(ValueError):
            image_frames({"single": "img/exercise/1/a.webp"})


if __name__ == "__main__":
    unittest.main()
