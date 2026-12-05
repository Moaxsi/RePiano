package com.ica.repiano.controlador;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/studio/audio")
public class StudioAudioController {
    private final JdbcClient db;
    private static final int LIMIT = 64 * 1024 * 1024;
    public StudioAudioController(JdbcClient db) { this.db = db; }

    @PutMapping(value="/{hash:[a-f0-9]{64}}", consumes=MediaType.APPLICATION_OCTET_STREAM_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void guardar(@PathVariable String hash, HttpServletRequest request) throws IOException, NoSuchAlgorithmException {
        if (request.getContentLengthLong() > LIMIT) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        byte[] bytes = request.getInputStream().readNBytes(LIMIT+1);
        if (bytes.length > LIMIT) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        if (bytes.length == 0 || !hash.equals(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        db.sql("insert into studio_audio (hash,audio) values (?,?) on conflict do nothing").param(hash).param(bytes).update();
    }
    @RequestMapping(value="/{hash:[a-f0-9]{64}}", method=RequestMethod.HEAD)
    public ResponseEntity<Void> existe(@PathVariable String hash) {
        boolean found=db.sql("select exists(select 1 from studio_audio where hash=?)").param(hash).query(Boolean.class).single();
        return found ? ResponseEntity.ok().build() : ResponseEntity.notFound().build();
    }
    @GetMapping("/{hash:[a-f0-9]{64}}")
    public ResponseEntity<byte[]> abrir(@PathVariable String hash) {
        return db.sql("select audio from studio_audio where hash=?").param(hash).query((rs,n)->rs.getBytes(1)).optional()
            .map(bytes->ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM).body(bytes))
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
    }
}
