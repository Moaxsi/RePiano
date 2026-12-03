package com.ica.repiano.servicio;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.List;

final class VideoEnlace {
    private VideoEnlace() {}

    static List<String> lista(String value) {
        return value == null ? List.of() : value.lines().map(String::trim).filter(link -> !link.isEmpty()).toList();
    }

    static String errorLista(String value) {
        List<String> links = lista(value);
        if (links.size() > 20) return "Añade como máximo 20 enlaces por canción.";
        for (int i = 0; i < links.size(); i++) {
            String link = links.get(i);
            if (link.length() > 2048) return "El enlace " + (i + 1) + " supera los 2048 caracteres.";
            if (!valido(link)) return "Revisa el enlace " + (i + 1) + ": usa SoundCloud, Spotify, Apple Music, YouTube o un archivo de Google Drive.";
        }
        return null;
    }

    static boolean valido(String value) {
        try {
            URI url = URI.create(value);
            if (!Set.of("https", "http").contains(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null) return false;
            String host = url.getHost().toLowerCase(java.util.Locale.ROOT);
            String path = url.getPath();
            if (host.equals("on.soundcloud.com")) return path.matches("/[A-Za-z0-9]+/?");
            if (Set.of("soundcloud.com", "www.soundcloud.com", "m.soundcloud.com").contains(host))
                return path.matches("/[\\w-]+/(?:[\\w-]+/)*[\\w-]+/?");
            if (host.equals("open.spotify.com"))
                return path.matches("/(?:intl-[a-z]{2}/)?(?:embed/)?(track|album|playlist|artist|episode|show)/[A-Za-z0-9]{22}/?");
            if (Set.of("music.apple.com", "embed.music.apple.com").contains(host))
                return path.matches("/[a-z]{2}/(album|song|playlist)/(?:[^/]+/)?[\\w.-]+/?");
            if (host.equals("youtu.be")) return path.matches("/[\\w-]{11}");
            if (Set.of("youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com").contains(host))
                return path.equals("/watch") ? query(url, "v").matches("[\\w-]{11}") : path.matches("/(embed|shorts|live)/[\\w-]{11}/?");
            if (host.equals("drive.google.com"))
                return path.matches("/file/d/[\\w-]+(/(view|preview|edit))?/?")
                    || (Set.of("/open", "/uc").contains(path) && query(url, "id").matches("[\\w-]+"));
            return false;
        } catch (IllegalArgumentException | NullPointerException e) { return false; }
    }

    private static String query(URI url, String name) {
        if (url.getRawQuery() == null) return "";
        for (String part : url.getRawQuery().split("&")) {
            String[] pair = part.split("=", 2);
            if (URLDecoder.decode(pair[0], StandardCharsets.UTF_8).equals(name))
                return pair.length == 2 ? URLDecoder.decode(pair[1], StandardCharsets.UTF_8) : "";
        }
        return "";
    }
}
