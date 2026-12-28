package breakout.hud;

import java.io.*;
import java.util.zip.InflaterInputStream;

/** Lecteur PNG minimal (textures du jeu), sans AWT : absent de certains Java fournis par Mojang. */
final class Png {
    int w, h;
    int[] argb;

    static Png read(InputStream in) throws IOException {
        DataInputStream d = new DataInputStream(new BufferedInputStream(in));
        d.readLong();
        Png p = new Png();
        ByteArrayOutputStream z = new ByteArrayOutputStream();
        byte[] pal = null, tr = null;
        int bits = 8, type = 6, inter = 0;
        for (;;) {
            int len = d.readInt(), tag = d.readInt();
            byte[] b = new byte[len];
            d.readFully(b);
            d.readInt();
            if (tag == 0x49484452) { DataInputStream i = new DataInputStream(new ByteArrayInputStream(b)); p.w = i.readInt(); p.h = i.readInt(); bits = i.read(); type = i.read(); i.read(); i.read(); inter = i.read(); }
            else if (tag == 0x504C5445) pal = b;
            else if (tag == 0x74524E53) tr = b;
            else if (tag == 0x49444154) z.write(b);
            else if (tag == 0x49454E44) break;
        }
        if (inter != 0 || bits == 16 || (long) p.w * p.h > 4 << 20) throw new IOException("PNG non géré");
        int ch = type == 6 ? 4 : type == 2 ? 3 : type == 4 ? 2 : 1, bpp = Math.max(1, ch * bits / 8), row = (p.w * ch * bits + 7) / 8;
        DataInputStream s = new DataInputStream(new InflaterInputStream(new ByteArrayInputStream(z.toByteArray())));
        byte[] prev = new byte[row], cur = new byte[row];
        p.argb = new int[p.w * p.h];
        for (int y = 0; y < p.h; y++) {
            int f = s.read();
            s.readFully(cur);
            for (int i = 0; i < row; i++) {
                int a = i >= bpp ? cur[i - bpp] & 255 : 0, b = prev[i] & 255, c = i >= bpp ? prev[i - bpp] & 255 : 0, v = 0;
                if (f == 1) v = a; else if (f == 2) v = b; else if (f == 3) v = (a + b) / 2;
                else if (f == 4) { int q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
                cur[i] += (byte) v;
            }
            for (int x = 0; x < p.w; x++) {
                int o;
                if (ch == 1) {
                    int v = bits == 8 ? cur[x] & 255 : (cur[x * bits / 8] >> (8 - bits - x * bits % 8)) & ((1 << bits) - 1);
                    if (type == 3) o = (tr != null && v < tr.length ? tr[v] & 255 : 255) << 24 | (pal[v * 3] & 255) << 16 | (pal[v * 3 + 1] & 255) << 8 | pal[v * 3 + 2] & 255;
                    else { int g = v * 255 / ((1 << bits) - 1); boolean clear = tr != null && tr.length > 1 && v == (tr[1] & 255); o = (clear ? 0 : 0xFF000000) | g * 0x10101; }
                } else {
                    int i = x * ch, r = cur[i] & 255;
                    if (ch == 2) o = (cur[i + 1] & 255) << 24 | r * 0x10101;
                    else o = (ch == 4 ? cur[i + 3] & 255 : 255) << 24 | r << 16 | (cur[i + 1] & 255) << 8 | cur[i + 2] & 255;
                }
                p.argb[y * p.w + x] = o;
            }
            byte[] t = prev; prev = cur; cur = t;
        }
        return p;
    }
}
