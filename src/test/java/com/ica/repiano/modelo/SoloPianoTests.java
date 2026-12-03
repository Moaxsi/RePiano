package com.ica.repiano.modelo;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SoloPianoTests {
    @Test void retainsAudioSettingsWhenOrderingAndAcceptsLegacyTakes() {
        var settings = new SoloPiano.Ajustes(true, "https://example.com/song.mp3", true, true, 12500);
        var take = new SoloPiano("Solo", 500, List.of(new SoloPiano.Nota(60, 1, 200, 300, 90), new SoloPiano.Nota(64, 1, 0, 100, 80)), Map.of(), Map.of(), settings);
        assertTrue(take.valido());
        assertEquals(settings, take.ordenado().ajustes());
        assertEquals(0, take.ordenado().notas().getFirst().inicio());
        assertTrue(new SoloPiano("Solo", 0, List.of(), Map.of(), Map.of()).valido());
    }
    @Test void rejectsInvalidAudioLinksAndOffsets() {
        for (String url : List.of("javascript:alert(1)", "https://user:pass@example.com/song.mp3", "https://example.com/page")) {
            assertFalse(new SoloPiano("Solo", 0, List.of(), Map.of(), Map.of(), new SoloPiano.Ajustes(false, url, false, false, 0)).valido());
        }
        assertFalse(new SoloPiano("Solo", 0, List.of(), Map.of(), Map.of(), new SoloPiano.Ajustes(false, "", false, false, -1)).valido());
    }
    @Test void sustainLevelIsOptionalAndLimitedToZeroThroughNine() {
        for (int level = 0; level <= 9; level++) {
            var settings = new SoloPiano.Ajustes(level > 0, "", true, true, 0, level);
            var take = new SoloPiano("Solo", 0, List.of(), Map.of(), Map.of(), settings);
            assertTrue(take.valido());
            assertEquals(level, take.ordenado().ajustes().nivelSustain());
        }
        for (int level : List.of(-1, 10)) {
            var settings = new SoloPiano.Ajustes(true, "", true, true, 0, level);
            assertFalse(new SoloPiano("Solo", 0, List.of(), Map.of(), Map.of(), settings).valido());
        }
    }
}
