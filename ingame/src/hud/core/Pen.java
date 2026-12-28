package breakout.hud;

import java.util.*;

/** Enregistre le dessin d'un élément pour connaître sa taille avant de le placer. */
final class Pen {
    private static final class Op { int kind; float x, y, w, h; int color; String s; Object stack; }
    private final List<Op> ops = new ArrayList<>();
    private final Screen out;
    float w, h;
    boolean panel = true;

    Pen(Screen s) { out = s; }
    private Op add(int k, float x, float y, float ow, float oh, int c) { Op o = new Op(); o.kind = k; o.x = x; o.y = y; o.w = ow; o.h = oh; o.color = c; ops.add(o); w = Math.max(w, x + ow); h = Math.max(h, y + oh); return o; }
    void rect(float x, float y, float rw, float rh, int c) { add(0, x, y, rw, rh, c); }
    void text(String s, float x, float y, int c) { add(1, x, y, out.textWidth(s), 8, c).s = s; }
    void item(Object stack, String id, float x, float y) { Op o = add(2, x, y, 16, 16, 0); o.stack = stack; o.s = id; }
    int width(String s) { return out.textWidth(s); }

    /** Place l'élément : x et y de 0 (gauche, haut) à 1 (droite, bas). */
    void play(Config.El e, float sw, int back) {
        if (ops.isEmpty()) return;
        float pad = panel ? 4 : 0, fw = (w + pad * 2) * e.scale, fh = (h + pad * 2) * e.scale;
        out.scale(e.x * (sw - fw), e.y * (360 - fh), e.scale);
        if (panel && back >>> 24 != 0) out.rect(0, 0, w + pad * 2, h + pad * 2, back);
        for (Op o : ops) {
            float x = o.x + pad, y = o.y + pad;
            if (o.kind == 0) out.rect(x, y, o.w, o.h, o.color);
            else if (o.kind == 1) out.text(o.s, x, y, o.color);
            else if (!out.item(o.stack, o.s, x, y)) { out.rect(x + 1, y + 1, 14, 14, 0x60FFFFFF); out.text(o.s.isEmpty() ? "?" : o.s.substring(o.s.lastIndexOf('.') + 1).substring(0, 1).toUpperCase(), x + 5, y + 4, 0xFFFFFFFF); }
        }
    }
}
