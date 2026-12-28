package breakout.hud;

import java.io.*;
import java.nio.*;
import java.text.Normalizer;
import java.util.*;
import java.util.zip.*;

/** Dessin OpenGL indépendant du jeu : une texture (police du jeu + icônes) et une liste de rectangles. */
abstract class GlScreen implements Screen {
    static final int ATLAS = 1024;
    private final Config cfg;
    private final int[] adv = new int[256];
    private final Map<String, Integer> icons = new HashMap<>();
    private int nextIcon = 0;
    private boolean ready;
    private ZipFile jar;
    protected float[] v = new float[8 * 6 * 512];
    protected int n;
    protected int fw, fh;
    private float ox, oy, sc = 1;

    GlScreen(Config c) { cfg = c; }
    /** Pour les tests : afficher même quand la souris n'est pas capturée. */
    boolean always() { return cfg.v.containsKey("always"); }
    /** Pixels RGBA -> texture. */
    abstract void upload(ByteBuffer b, int x, int y, int w, int h);
    abstract boolean open();
    abstract void flush();
    abstract void close();

    private void put(Png p, int sx, int sy, int w, int h, int x, int y, int tint) {
        ByteBuffer b = ByteBuffer.allocateDirect(w * h * 4);
        for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
            int c = p == null ? -1 : p.argb[(sy + j) * p.w + sx + i];
            b.put((byte) ((c >> 16 & 255) * (tint >> 16 & 255) / 255)).put((byte) ((c >> 8 & 255) * (tint >> 8 & 255) / 255)).put((byte) ((c & 255) * (tint & 255) / 255)).put((byte) (c >>> 24));
        }
        ((Buffer) b).flip();
        upload(b, x, y, w, h);
    }
    private Png png(String name) {
        try {
            if (jar == null) jar = new ZipFile(cfg.v.getOrDefault("jar", ""));
            ZipEntry e = jar.getEntry(name);
            if (e == null) return null;
            try (InputStream in = jar.getInputStream(e)) { return Png.read(in); }
        } catch (IOException e) { return null; }
    }
    private void load() {
        ready = true;
        put(null, 0, 0, 4, 4, ATLAS - 4, ATLAS - 4, -1);
        Png f = png("assets/minecraft/textures/font/ascii.png");
        if (f == null) f = png("font/default.png");
        if (f == null) throw new IllegalStateException("police du jeu introuvable");
        int cell = f.w / 16;
        put(f, 0, 0, Math.min(f.w, 128), Math.min(f.h, 128), 0, 0, -1);
        for (int c = 0; c < 256; c++) {
            int last = -1;
            for (int x = 0; x < cell; x++) for (int y = 0; y < cell; y++) if (f.argb[(c / 16 * cell + y) * f.w + c % 16 * cell + x] >>> 24 != 0) last = x;
            adv[c] = last < 0 ? 4 : last + 2;
        }
    }
    public boolean begin() {
        if (!open()) return false;
        n = 0; ox = oy = 0; sc = fh / 360f;
        if (!ready) try { load(); } catch (RuntimeException e) { close(); throw e; }
        return true;
    }
    public void end() { flush(); close(); }
    public float width() { return fw / (fh / 360f); }
    public void scale(float x, float y, float s) { float u = fh / 360f; ox = x * u; oy = y * u; sc = s * u; }

    private void vert(float x, float y, float u, float w, int c) {
        if (n + 8 > v.length) v = Arrays.copyOf(v, v.length * 2);
        v[n++] = x; v[n++] = y; v[n++] = u; v[n++] = w;
        v[n++] = (c >> 16 & 255) / 255f; v[n++] = (c >> 8 & 255) / 255f; v[n++] = (c & 255) / 255f; v[n++] = (c >>> 24) / 255f;
    }
    private void quad(float x, float y, float w, float h, float u, float t, float uw, float th, int c) {
        float x0 = Math.round(ox + x * sc), y0 = Math.round(oy + y * sc), x1 = Math.round(ox + (x + w) * sc), y1 = Math.round(oy + (y + h) * sc);
        float a = u / ATLAS, b = t / ATLAS, d = (u + uw) / ATLAS, e = (t + th) / ATLAS;
        vert(x0, y0, a, b, c); vert(x0, y1, a, e, c); vert(x1, y1, d, e, c);
        vert(x0, y0, a, b, c); vert(x1, y1, d, e, c); vert(x1, y0, d, b, c);
    }
    public void rect(float x, float y, float w, float h, int c) { if (w > 0 && h > 0) quad(x, y, w, h, ATLAS - 3, ATLAS - 3, 1, 1, c); }

    private static final String MARKS = "\u0300\u0301\u0302\u0308\u0327";
    private void chars(String s, float x, float y, int c) {
        for (char ch : plain(s).toCharArray()) {
            int m = MARKS.indexOf(ch);
            if (m >= 0) { mark(m, x, y, c); continue; }
            if (Character.getType(ch) == Character.NON_SPACING_MARK) continue;
            if (ch > 126 || ch < 32) ch = '?';
            if (ch != ' ') quad(x, y, 8, 8, ch % 16 * 8, ch / 16 * 8, 8, 8, c);
            last = ch;
            x += adv[ch];
        }
    }
    private char last;
    /** Accents dessinés à la main : la police de base du jeu n'en a pas dans toutes les versions. x : fin de la lettre. */
    private void mark(int m, float x, float y, int c) {
        if (Character.isUpperCase(last) && m < 4) y -= 2;
        float l = x - adv[last];
        if (last == 'i') l -= 2;
        if (m == 0) { rect(l + 1, y, 1, 1, c); rect(l + 2, y + 1, 1, 1, c); }
        else if (m == 1) { rect(l + 3, y, 1, 1, c); rect(l + 2, y + 1, 1, 1, c); }
        else if (m == 2) { rect(l + 2, y, 1, 1, c); rect(l + 1, y + 1, 1, 1, c); rect(l + 3, y + 1, 1, 1, c); }
        else if (m == 3) { rect(l + 1, y, 1, 1, c); rect(l + 3, y, 1, 1, c); }
        else { rect(l + 2, y + 7, 1, 1, c); rect(l + 1, y + 8, 1, 1, c); }
    }
    public void text(String s, float x, float y, int c) {
        chars(s, x + 1, y + 1, c & 0xFF000000 | (c & 0xFCFCFC) >> 2);
        chars(s, x, y, c);
    }
    public int textWidth(String s) {
        int w = 0;
        for (char ch : plain(s).toCharArray()) if (Character.getType(ch) != Character.NON_SPACING_MARK) w += adv[ch > 126 || ch < 32 ? '?' : ch];
        return w;
    }
    public boolean item(Object st, String id, float x, float y) {
        Integer i = icons.get(id);
        if (i == null) {
            i = -1;
            if (nextIcon < 3500) for (String t : Names.textures(id)) {
                Png p = png(t);
                if (p == null || p.w < 16 || p.h < 16 || p.w > 16) continue;
                i = nextIcon++;
                put(p, 0, 0, 16, 16, i % 64 * 16, 128 + i / 64 * 16, id.contains("leather_") || id.contains("Cloth") ? 0xA06540 : 0xFFFFFF);
                break;
            }
            icons.put(id, i);
        }
        if (i < 0) return false;
        quad(x, y, 16, 16, i % 64 * 16, 128 + i / 64 * 16, 16, 16, -1);
        return true;
    }

    /** Images personnalisées (note, pochette). Mémorisées par identifiant + "sceau" pour ré-uploader si l'image change. */
    private final Map<String, int[]> imgs = new HashMap<>(); // [slot, seal]
    private int nextImg = 0; // 0..3 : 4 blocs de 64x64 en haut à droite de l'atlas
    public boolean image(String id, Png p, float x, float y, float w, float h) {
        if (p == null || p.w <= 0 || p.h <= 0) return false;
        int[] got = imgs.get(id);
        int seal = p.argb.length ^ p.w * 31 ^ p.argb[0];
        if (got == null) {
            if (nextImg >= 4) return false;
            got = new int[] { nextImg++, seal - 1 };
            imgs.put(id, got);
        }
        if (got[1] != seal) { uploadImage(got[0], p); got[1] = seal; }
        int slot = got[0];
        int ax = 128 + (slot & 1) * 64, ay = (slot >> 1) * 64;
        quad(x, y, w, h, ax, ay, 64, 64, -1);
        return true;
    }
    /** Met à l'échelle n'importe quelle image vers un bloc de 64x64 de l'atlas, moyenne de 2x2 pour les gros. */
    private void uploadImage(int slot, Png p) {
        ByteBuffer b = ByteBuffer.allocateDirect(64 * 64 * 4);
        for (int j = 0; j < 64; j++) for (int i = 0; i < 64; i++) {
            int sx = i * p.w / 64, sy = j * p.h / 64;
            int c = p.argb[sy * p.w + sx];
            b.put((byte) (c >> 16 & 255)).put((byte) (c >> 8 & 255)).put((byte) (c & 255)).put((byte) (c >>> 24));
        }
        ((Buffer) b).flip();
        int ax = 128 + (slot & 1) * 64, ay = (slot >> 1) * 64;
        upload(b, ax, ay, 64, 64);
    }
    /** La police du jeu utilisée ici ne contient que les caractères simples : accents séparés, ponctuation remplacée. */
    private static String plain(String s) {
        s = s.replace('\u2013', '-').replace('\u2014', '-').replace('\u2019', '\'').replace('\u2018', '\'').replace('\u201c', '"').replace('\u201d', '"').replace('\u00ab', '"').replace('\u00bb', '"').replace("\u2026", "...").replace("\u0153", "oe").replace("\u00a0", " ");
        return Normalizer.normalize(s, Normalizer.Form.NFD);
    }
}
