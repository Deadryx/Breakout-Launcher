package breakout.hud;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** hud.cfg : écrit par le launcher, relu en jeu dès qu'il change. Lignes « clé=valeur » ; éléments : « el.nom=x,y,taille ». */
final class Config {
    static final class El { float x, y, scale; String data; }
    final Map<String, El> els = new LinkedHashMap<>();
    final Map<String, String> v = new HashMap<>();
    int text = 0xFFFFFFFF, back = 0x80000000, accent = 0xFF8B5CF6;
    /** Styles : 0 bloc opaque (classique), 1 contour, 2 sans fond, 3 arrondi. */
    int style = 0;
    /** Nombre maximum d'images par seconde pour le HUD (0 = aucune limite). */
    int rate = 30;
    /** Inventaire : afficher seulement le nombre d'objets, pas les icônes. */
    boolean invCount = false;
    /** Touche de bascule du mode édition (code LWJGL), 0 = désactivé. Par défaut F6. */
    int editKey = 0;
    private final File file;
    private long next, stamp = -1;

    Config(File f) { file = f; }
    static int color(String s, int or) { try { return (int) Long.parseLong(s, 16); } catch (Exception e) { return or; } }
    static int intOf(String s, int or) { try { return Integer.parseInt(s); } catch (Exception e) { return or; } }
    void poll(long now) {
        if (now < next) return;
        next = now + 500;
        long t = file.lastModified() ^ file.length() << 1;
        if (t == stamp) return;
        Map<String, String> n = new HashMap<>();
        Map<String, El> e = new LinkedHashMap<>();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            for (String l; (l = r.readLine()) != null;) {
                int i = l.indexOf('=');
                if (i < 0) continue;
                String k = l.substring(0, i), x = l.substring(i + 1);
                if (!k.startsWith("el.")) { n.put(k, x); continue; }
                String[] p = x.split(",", 4);
                El o = new El(); o.x = Float.parseFloat(p[0]); o.y = Float.parseFloat(p[1]); o.scale = Float.parseFloat(p[2]);
                if (p.length > 3) o.data = p[3];
                e.put(k.substring(3), o);
            }
        } catch (Exception ex) { return; } // fichier en cours d'écriture : on garde l'ancien
        stamp = t;
        v.clear(); v.putAll(n); els.clear(); els.putAll(e);
        text = color(n.get("text"), text); back = color(n.get("back"), back); accent = color(n.get("accent"), accent);
        style = intOf(n.get("style"), 0);
        rate = intOf(n.get("rate"), 30);
        invCount = "1".equals(n.get("invCount"));
        editKey = intOf(n.get("editKey"), 0);
    }
}
