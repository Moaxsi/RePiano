package com.ica.repiano.servicio;

import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class VideoEnlaceTests {
    @Test void admiteListasOrdenadasSinCambiarLosEnlacesAnteriores() {
        String youtube = "https://youtu.be/M7lc1UVf-VE";
        String drive = "https://drive.google.com/file/d/example/view?resourcekey=abc";
        String sound = "https://soundcloud.com/artist/song/s-secret?si=abc";
        assertEquals(List.of(), VideoEnlace.lista(null));
        assertEquals(List.of(youtube), VideoEnlace.lista(youtube));
        String varios = " " + youtube + "\r\n\n" + drive + "\n" + sound + " ";
        assertEquals(List.of(youtube, drive, sound), VideoEnlace.lista(varios));
        assertNull(VideoEnlace.errorLista(varios));
        assertNotNull(VideoEnlace.errorLista(youtube + "\nhttps://youtube.com.evil.test/a"));
        assertNotNull(VideoEnlace.errorLista((youtube + "\n").repeat(21)));
        assertNotNull(VideoEnlace.errorLista(youtube + "?token=" + "a".repeat(2048)));
        assertNull(VideoEnlace.errorLista((youtube + "\n").repeat(20)));
    }
    @Test void aceptaAudioYVideoDeLosServiciosSoportados() {
        for (String link : List.of(
                "https://on.soundcloud.com/NMdW5HVohpSpe6cThm",
                "https://soundcloud.com/artist/song/s-secret?si=abc",
                "https://open.spotify.com/intl-es/track/0Lr4kGOYn9l83EjuK6cZFQ?si=abc",
                "https://open.spotify.com/playlist/0Lr4kGOYn9l83EjuK6cZFQ",
                "https://music.apple.com/pe/album/example/123456?i=789",
                "https://music.apple.com/pe/playlist/example/pl.123",
                "https://youtu.be/M7lc1UVf-VE",
                "https://drive.google.com/file/d/example/view?resourcekey=abc")) {
            assertTrue(VideoEnlace.valido(link), link);
        }
    }

    @Test void rechazaDominiosFalsosYEnlacesNoReproducibles() {
        for (String link : List.of(
                "https://soundcloud.com.evil.test/a/b", "https://user:pass@soundcloud.com/a/b",
                "javascript:alert(1)", "https://soundcloud.com/artist", "https://on.soundcloud.com/",
                "https://open.spotify.com/track/invalid", "https://music.apple.com/pe/artist/name/123")) {
            assertFalse(VideoEnlace.valido(link), link);
        }
    }
}
