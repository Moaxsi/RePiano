import unittest

import numpy as np

from piano_alta_resolucion import decode_notes, playable_hands


class PianoDecoderTests(unittest.TestCase):
    def test_octaves_repeated_attacks_dynamics_and_pedal(self):
        # Ten milliseconds per frame. Two octaves are played together, then a
        # repeated lower key produces a weak upper harmonic.
        onset, offset, frame, velocity = [np.zeros((100, 88)) for _ in range(4)]
        pedal = np.zeros((100, 1))
        for start, end, key, confidence, level in [
            (10, 28, 39, .92, .65), (10, 28, 51, .84, .5),
            (30, 52, 39, .9, .45), (30, 52, 51, .41, .32),
        ]:
            onset[start, key] = confidence
            frame[start:end, key] = .9
            offset[end, key] = .9
            velocity[start, key] = level
        pedal[15:55] = .92
        notes, changes = decode_notes((onset, offset, frame, velocity, pedal))
        self.assertEqual(sorted(notes), [(.1, .28, 60, .65), (.1, .28, 72, .5), (.3, .52, 60, .45)])
        self.assertEqual(changes, [(.15, True), (.55, False)])

    def test_two_hands_keep_quiet_melody_above_loud_chords(self):
        notes = [(0, 2, p, .8) for p in [48, 52, 55]] + [(0, 1, 75, .42),
                 (.5, 1.1, 74, .52), (1, 2, 75, .51), (1, 2, 48, .7)]
        left, right = playable_hands(notes)
        self.assertEqual([n[2] for n in left], [48, 52, 55, 48])
        self.assertEqual([n[2] for n in right], [75, 74, 75])
        self.assertLess(right[0][1], right[1][0])
        self.assertLess(left[0][1], left[-1][0])

    def test_overlapping_dense_changes_remain_reachable(self):
        pitches = [[43, 48, 52, 55, 60, 64, 67, 72], [46, 53, 58, 63, 70], [38, 41, 45, 76]]
        notes = [(i * .35 + j * .004, 2, key, .6) for i, chord in enumerate(pitches) for j, key in enumerate(chord)]
        source = {(n[0], n[2]) for n in notes}
        for hand, capacity in zip(playable_hands(notes), [3, 2]):
            for start, end, pitch, _ in hand:
                self.assertIn((start, pitch), source)
                self.assertGreater(end, start)
                keys = [k for a, b, k, _ in hand if a <= start < b]
                self.assertLessEqual(len(keys), capacity)
                self.assertLessEqual(max(keys) - min(keys), 12)

    def test_fast_restrike_is_a_new_attack_in_either_hand(self):
        left, right = playable_hands([(0, .23, 72, .5), (.04, .21, 72, .6)])
        self.assertFalse(left)
        self.assertEqual([n[0] for n in right], [0, .04])
        self.assertLess(right[0][1], right[1][0])

    def test_silence_produces_no_notes(self):
        silence = np.zeros((21, 88))
        self.assertEqual(decode_notes([silence] * 4 + [silence[:, :1]]), ([], []))


if __name__ == "__main__":
    unittest.main()
