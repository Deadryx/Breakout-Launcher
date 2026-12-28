package breakout.hud;

import java.util.*;

/** Enregistre le dessin d'un élément pour connaître sa taille avant de le placer. */
final class Pen {
    private static final class Op { int kind; float x, y, w, h; int color; String s; Object stack; Png img; }
    private final List<Op> ops = new ArrayList<>();
    private final Screen out;
    float w, h;
    boolean panel = true;
    /** Dernière position d'écran après `play` : [x, y, largeur, hauteur]. Utile pour le test de survol (mode édition). */
    float[] bounds;

    Pen(Screen s) { out = s; }
    private Op add(int k, float x, float y, float ow, float oh, int c) { Op o = new Op(); o.kind = k; o.x = x; o.y = y; o.w = ow; o.h = oh; o.color = c; ops.add(o); w = Math.max(w, x + ow); h = Math.max(h, y + oh); return o; }
    void rect(float x, float y, float rw, float rh, int c) { add(0, x, y, rw, rh, c); }
    void text(String s, float x, float y, int c) { add(1, x, y, out.textWidth(s), 8, c).s = s; }
    void item(Object stack, String id, float x, float y) { Op o = add(2, x, y, 16, 16, 0); o.stack = stack; o.s = id; }
    void image(String id, Png img, float x, float y, float iw, float ih) { Op o = add(3, x, y, iw, ih, 0); o.s = id; o.img = img; }
    int width(String s) { return out.textWidth(s); }

    /** Place l'élément : x et y de 0 (gauche, haut) à 1 (droite, bas). */
    void play(Config.El e, float sw, Config cfg) {
        if (ops.isEmpty()) return;
        int back = cfg.back, accent = cfg.accent, style = cfg.style;
        float pad = panel ? (style == 1 ? 5 : 4) : 0;
        float fw = (w + pad * 2) * e.scale, fh = (h + pad * 2) * e.scale;
        float px = e.x * (sw - fw), py = e.y * (360 - fh);
        bounds = new float[] { px, py, fw, fh };
        out.scale(px, py, e.scale);
        if (panel) background(style, back, accent, pad);
        for (Op o : ops) {
            float x = o.x + pad, y = o.y + pad;
            if (o.kind == 0) out.rect(x, y, o.w, o.h, o.color);
            else if (o.kind == 1) out.text(o.s, x, y, o.color);
            else if (o.kind == 2) { if (!out.item(o.stack, o.s, x, y)) { out.rect(x + 1, y + 1, 14, 14, 0x60FFFFFF); out.text(o.s.isEmpty() ? "?" : o.s.substring(o.s.lastIndexOf('.') + 1).substring(0, 1).toUpperCase(), x + 5, y + 4, 0xFFFFFFFF); } }
            else if (o.kind == 3) { if (!out.image(o.s, o.img, x, y, o.w, o.h)) out.rect(x, y, o.w, o.h, 0x40FFFFFF); }
        }
    }
    private void background(int style, int back, int accent, float pad) {
        float bw = w + pad * 2, bh = h + pad * 2;
        if (style == 2) return; // sans fond
        if (style == 1) { // contour
            if (back >>> 24 != 0) out.rect(0, 0, bw, bh, back);
            int ac = accent;
            out.rect(0, 0, bw, 1, ac); out.rect(0, bh - 1, bw, 1, ac);
            out.rect(0, 0, 1, bh, ac); out.rect(bw - 1, 0, 1, bh, ac);
            return;
        }
        if (style == 3) { // arrondi (coins coupés d'1 pixel)
            if (back >>> 24 == 0) return;
            out.rect(1, 0, bw - 2, 1, back); out.rect(1, bh - 1, bw - 2, 1, back);
            out.rect(0, 1, bw, bh - 2, back);
            return;
        }
        if (back >>> 24 != 0) out.rect(0, 0, bw, bh, back);
    }
}
