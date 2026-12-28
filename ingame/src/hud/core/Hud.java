package breakout.hud;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

public final class Hud {
    private final File dir;
    private final Class<?> from;
    private final ClassLoader loader;
    private final Config cfg;
    private Game game;
    private Screen gl;
    private NativeScreen nat;
    private boolean said;
    // images par seconde, clics
    private final ArrayDeque<Long> frames = new ArrayDeque<>(), left = new ArrayDeque<>(), right = new ArrayDeque<>();
    private boolean wasL, wasR;
    private long lastFrame, worst, worstAt;
    private int low;
    private String music = "";
    private long musicAt;

    public Hud(File dir, Class<?> from, ClassLoader loader) { this.dir = dir; this.from = from; this.loader = loader != null ? loader : Thread.currentThread().getContextClassLoader(); cfg = new Config(new File(dir, "hud.cfg")); }

    private Game game(long now) {
        cfg.poll(now);
        if (game == null) game = new Game(new File(cfg.v.getOrDefault("names", "")), loader);
        return game;
    }
    /** Versions jusqu'à 1.21.11 : juste avant l'affichage de l'image. */
    public void frame() throws Exception {
        long now = System.currentTimeMillis();
        tick();
        cfg.poll(now);
        if (gl == null) {
            String lw = from.getName().contains("glfw") ? "breakout.hud.Lw3" : "breakout.hud.Lw2";
            gl = (Screen) Class.forName(lw, true, Hud.class.getClassLoader()).getDeclaredConstructor(Config.class).newInstance(cfg);
        }
        if (gl.begin()) draw(gl, now);
    }
    /** 26.1 et plus : pendant que le jeu prépare son interface. */
    public void gui(Object graphics) throws Exception {
        long now = System.currentTimeMillis();
        tick();
        if (nat == null) nat = new NativeScreen(from, game(now));
        nat.graphics = graphics;
        if (nat.begin()) draw(nat, now);
    }

    private void tick() {
        long t = System.nanoTime();
        frames.add(t);
        while (t - frames.peek() > 1000000000L) frames.poll();
        if (lastFrame != 0) worst = Math.max(worst, t - lastFrame);
        if (t - worstAt > 2000000000L) { low = worst > 0 ? (int) (1000000000L / worst) : 0; worst = 0; worstAt = t; }
        lastFrame = t;
    }
    private static void clicks(ArrayDeque<Long> q, boolean edge, long now) { if (edge) q.add(now); while (!q.isEmpty() && now - q.peek() > 1000) q.poll(); }

    private void draw(Screen s, long now) {
        try {
            Game g = game(now);
            Object opt = g.options(), p = g.player();
            if (g.flag("hideGui", opt) || g.flag("hidden", g.get("hud", g.get("gui", g.get("mc", null))))) return; // F1
            boolean l = down(s, g, opt, "kAttack", 5), r = down(s, g, opt, "kUse", 6);
            clicks(left, l && !wasL, now); clicks(right, r && !wasR, now);
            wasL = l; wasR = r;
            for (Map.Entry<String, Config.El> e : cfg.els.entrySet()) {
                Pen n = new Pen(s);
                element(e.getKey(), n, s, g, p, opt, now, l, r);
                n.play(e.getValue(), s.width(), cfg.back);
            }
            if (!said) { said = true; System.out.println("[Breakout HUD] actif : " + s.getClass().getSimpleName() + ", joueur " + (p != null) + ", éléments " + cfg.els.keySet()); }
        } finally { s.end(); }
    }
    private boolean down(Screen s, Game g, Object opt, String key, int phys) {
        Object k = g.get(key, opt), v = g.get("keyDown", k);
        return v instanceof Boolean ? (Boolean) v : s.key(phys);
    }
    private final Map<String, String> labels = new HashMap<>();
    private long labelsAt;
    private String label(Screen s, Game g, Object opt, String key, String or) {
        String hit = labels.get(key);
        if (hit != null) return hit;
        Object k = g.get(key, opt), v = g.get("keyLabel", k);
        String t = or;
        if (v instanceof String) t = (String) v;
        else if (v != null) try { t = String.valueOf(Component.text(v)); } catch (Throwable e) { /* garde la lettre par défaut */ }
        else { double c = g.num("keyCode", k, 0); if (c > 0) { String n = s.keyName((int) c); if (n != null) t = n; } }
        t = t.toUpperCase(Locale.ROOT);
        if (t.length() > 3) t = t.substring(0, 3);
        labels.put(key, t);
        return t;
    }

    private void element(String key, Pen n, Screen s, Game g, Object p, Object opt, long now, boolean l, boolean r) {
        int c = cfg.text;
        switch (key) {
            case "fps": n.text(frames.size() + " FPS", 0, 0, c); break;
            case "cps": n.text(left.size() + " | " + right.size() + " CPS", 0, 0, c); break;
            case "keys": keys(n, s, g, opt, l, r); break;
            case "coords": if (p != null) {
                n.text(String.format(Locale.ROOT, "X %.1f  Y %.1f  Z %.1f", x(g, p), g.num("y", p, 0), g.num("z", p, 0)), 0, 0, c);
                n.text(facing(g, p), 0, 11, cfg.accent);
            } break;
            case "ping": { double ms = ping(g, p); if (ms >= 0) n.text((int) ms + " ms", 0, 0, ms < 80 ? 0xFF7CE38B : ms < 180 ? 0xFFFFD166 : 0xFFFF6B6B); break; }
            case "armor": if (p != null) armor(n, g, p); break;
            case "effects": if (p != null) effects(n, g, p); break;
            case "food": if (p != null) {
                Object f = g.get("food", p);
                double lv = g.num("foodLevel", f, 0), sat = g.num("saturation", f, 0);
                n.text("Faim " + (int) lv + "/20", 0, 0, c); bar(n, 0, 10, 80, lv / 20, 0xFFE0A050);
                n.text(String.format(Locale.ROOT, "Saturation %.1f", sat), 0, 16, c); bar(n, 0, 26, 80, sat / 20, 0xFFFFD84D);
            } break;
            case "info": info(n, g, p); break;
            case "inv": if (p != null) inventory(n, g, p); break;
            case "doll": n.panel = false; doll(n, g, p); break;
            case "music": {
                if (now - musicAt > 1000) { musicAt = now; music = read(new File(dir, "music.txt")); }
                int i = music.indexOf('\n');
                if (i > 0) { n.text(cut(n, music.substring(0, i)), 0, 0, c); n.text(cut(n, music.substring(i + 1).trim()), 0, 11, cfg.accent); }
                break;
            }
            default:
        }
    }
    private static String cut(Pen n, String s) { if (n.width(s) <= 130) return s; while (s.length() > 1 && n.width(s + "...") > 130) s = s.substring(0, s.length() - 1); return s.trim() + "..."; }
    private static String read(File f) { try { return new String(java.nio.file.Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); } catch (IOException e) { return ""; } }
    private static double x(Game g, Object p) { return g.num("x", p, 0); }
    private static final String[] DIR = { "Sud (+Z)", "Sud-Ouest", "Ouest (-X)", "Nord-Ouest", "Nord (-Z)", "Nord-Est", "Est (+X)", "Sud-Est" };
    private static String facing(Game g, Object p) { return DIR[(int) Math.floor(((g.num("yaw", p, 0) % 360 + 360) % 360 + 22.5) / 45) & 7]; }
    private static double ping(Game g, Object p) { Object i = g.get("playerInfo", g.get("connection", p), g.get("uuid", p)); return g.num("ping", i, -1); }
    private static void bar(Pen n, float x, float y, float w, double v, int c) { n.rect(x, y, w, 2, 0x60000000); n.rect(x, y, (float) (w * Math.max(0, Math.min(1, v))), 2, c); }

    private void keys(Pen n, Screen s, Game g, Object o, boolean l, boolean r) {
        n.panel = false;
        String[] k = { "kForward", "kLeft", "kBack", "kRight" }, or = { "Z", "Q", "S", "D" };
        for (int i = 0; i < 4; i++) cell(n, i == 0 ? 22 : (i - 1) * 22, i == 0 ? 0 : 22, 20, 20, label(s, g, o, k[i], or[i]), down(s, g, o, k[i], i));
        cell(n, 0, 44, 31, 16, left.size() + " CPS", l);
        cell(n, 33, 44, 31, 16, right.size() + " CPS", r);
        boolean j = down(s, g, o, "kJump", 4);
        n.rect(0, 62, 64, 10, j ? cfg.accent : cfg.back);
        n.rect(20, 66, 24, 1, cfg.text);
    }
    private void cell(Pen n, float x, float y, float w, float h, String t, boolean on) {
        n.rect(x, y, w, h, on ? cfg.accent : cfg.back);
        n.text(t, x + (w - n.width(t) + 1) / 2, y + (h - 7) / 2, cfg.text);
    }
    private void armor(Pen n, Game g, Object p) {
        Object inv = g.get("inventory", p);
        int y = 0, sel = (int) g.num("selected", inv, 0);
        for (int slot : new int[] { 39, 38, 37, 36, sel }) {
            Object st = g.stack(inv, slot);
            if (st == null) continue;
            n.item(st, g.id(st), 0, y);
            double max = g.num("maxDamage", st, 0);
            if (max > 0) {
                double left = max - g.num("damage", st, 0), q = left / max;
                int c = q > .5 ? 0xFF7CE38B : q > .2 ? 0xFFFFD166 : 0xFFFF6B6B;
                n.text(String.valueOf((int) left), 20, y + 2, c); bar(n, 20, y + 12, 30, q, c);
            } else n.text("x" + (int) g.num("count", st, 1), 20, y + 4, cfg.text);
            y += 18;
        }
    }
    private void effects(Pen n, Game g, Object p) {
        Object all = g.get("effects", p);
        if (!(all instanceof Collection)) return;
        int y = 0;
        for (Object e : ((Collection<?>) all).toArray()) {
            int lv = (int) g.num("fxLevel", e, 0) + 1, t = (int) g.num("fxTime", e, 0);
            boolean inf = t < 0 || t > 20 * 3600 * 9;
            n.text(Names.effect(String.valueOf(g.get("fxName", e))) + (lv > 1 ? " " + lv : ""), 0, y, cfg.text);
            String d = inf ? "infini" : String.format(Locale.ROOT, "%d:%02d", t / 1200, t / 20 % 60);
            n.text(d, 110 - n.width(d), y, cfg.accent);
            bar(n, 0, y + 10, 110, inf ? 1 : t / 3600.0, t < 200 && !inf ? 0xFFFF6B6B : cfg.accent);
            y += 16;
        }
    }
    private void info(Pen n, Game g, Object p) {
        List<String> a = new ArrayList<>();
        if (p != null) {
            double x = x(g, p), y = g.num("y", p, 0), z = g.num("z", p, 0);
            int bx = (int) Math.floor(x), bz = (int) Math.floor(z);
            a.add(String.format(Locale.ROOT, "Position  %.2f / %.2f / %.2f", x, y, z));
            a.add("Chunk  " + (bx >> 4) + " " + (bz >> 4) + "  (bloc " + (bx & 15) + " " + (bz & 15) + ")");
            a.add(String.format(Locale.ROOT, "Direction  %s  %.0f / %.0f", facing(g, p), ((g.num("yaw", p, 0) + 180) % 360 + 360) % 360 - 180, g.num("pitch", p, 0)));
        }
        a.add("Images  " + frames.size() + " FPS (minimum " + low + ")");
        Runtime r = Runtime.getRuntime();
        a.add("Mémoire  " + (r.totalMemory() - r.freeMemory() >> 20) + " / " + (r.maxMemory() >> 20) + " Mo");
        for (int i = 0; i < a.size(); i++) n.text(a.get(i), 0, i * 11, cfg.text);
    }
    private void inventory(Pen n, Game g, Object p) {
        Object inv = g.get("inventory", p);
        for (int i = 0; i < 27; i++) {
            int x = i % 9 * 18, y = i / 9 * 18;
            n.rect(x, y, 17, 17, 0x30FFFFFF);
            Object st = g.stack(inv, i + 9);
            if (st == null) continue;
            n.item(st, g.id(st), x, y);
            int c = (int) g.num("count", st, 1);
            if (c > 1) { String t = String.valueOf(c); n.text(t, x + 18 - n.width(t), y + 9, 0xFFFFFFFF); }
        }
    }

    /** Personnage vu de face, d'après le skin copié par le launcher. */
    private Png skin; private boolean noSkin;
    private void doll(Pen n, Game g, Object p) {
        if (skin == null && !noSkin) try (InputStream in = new FileInputStream(new File(dir, "skin.png"))) { skin = Png.read(in); } catch (Exception e) { noSkin = true; }
        if (skin == null || skin.w != 64) return;
        boolean old = skin.h < 64, slim = "1".equals(cfg.v.get("slim")), sn = g.flag("sneak", p);
        int a = slim ? 3 : 4, d = sn ? 2 : 0;
        float step = g.flag("sprint", p) ? (float) Math.sin(System.nanoTime() / 1e8) * 1.5f : 0;
        part(n, 4, 20, 4, 12, 4, 20 + (step > 0 ? -step : 0)); if (old) part(n, 4, 20, 4, 12, 8, 20 + Math.min(0, step)); else part(n, 20, 52, 4, 12, 8, 20 + Math.min(0, step));
        part(n, 20, 20, 8, 12, 4, 8 + d); part(n, 44, 20, a, 12, 4 - a, 8 + d); if (old) part(n, 44, 20, a, 12, 12, 8 + d); else part(n, 36, 52, a, 12, 12, 8 + d);
        part(n, 8, 8, 8, 8, 4, d * 1.5f);
        if (!old) { part(n, 20, 36, 8, 12, 4, 8 + d); part(n, 44, 36, a, 12, 4 - a, 8 + d); part(n, 52, 52, a, 12, 12, 8 + d); }
        part(n, 40, 8, 8, 8, 4, d * 1.5f);
        n.w = 32; n.h = 66;
    }
    private void part(Pen n, int u, int v, int w, int h, float x, float y) {
        for (int j = 0; j < h; j++) for (int i = 0; i < w;) {
            int c = skin.argb[(v + j) * 64 + u + i], k = i + 1;
            while (k < w && skin.argb[(v + j) * 64 + u + k] == c) k++;
            if (c >>> 24 > 127) n.rect((x + i) * 2, (y + j) * 2, (k - i) * 2, 2, c | 0xFF000000);
            i = k;
        }
    }
}
