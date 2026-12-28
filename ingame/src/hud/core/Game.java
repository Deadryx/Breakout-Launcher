package breakout.hud;

import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Lecture des données du jeu, à partir du fichier de noms préparé par le launcher. Une donnée introuvable vaut null. */
final class Game {
    private final Map<String, List<String[]>> names = new HashMap<>();
    private final Map<String, Object> found = new HashMap<>();
    private static final Object NONE = new Object();
    final ClassLoader loader;

    Game(File f, ClassLoader loader) {
        this.loader = loader;
        if (!f.isFile()) return;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            for (String l; (l = r.readLine()) != null;) {
                String[] p = l.split("\t");
                if (p.length == 5) names.computeIfAbsent(p[0], k -> new ArrayList<>()).add(p);
            }
        } catch (IOException e) { System.out.println("[Breakout HUD] noms illisibles : " + e); }
    }
    private static String desc(Class<?> c) {
        if (c == void.class) return "V";
        return Array.newInstance(c, 0).getClass().getName().substring(1).replace('.', '/');
    }
    private static String desc(Method m) {
        StringBuilder b = new StringBuilder("(");
        for (Class<?> c : m.getParameterTypes()) b.append(desc(c));
        return b.append(')').append(desc(m.getReturnType())).toString();
    }
    private Object find(String key, Object on) {
        Object hit = found.get(key);
        if (hit != null) return hit;
        hit = NONE;
        for (String[] p : names.getOrDefault(key, Collections.emptyList())) try {
            Class<?> top = Class.forName(p[2], false, loader);
            if (on != null && !top.isInstance(on)) continue;
            for (Class<?> c = top; c != null && hit == NONE; c = c.getSuperclass()) {
                if (p[1].equals("f")) { for (Field f : c.getDeclaredFields()) if (f.getName().equals(p[3]) && (p[4].equals("*") || desc(f.getType()).equals(p[4]))) { f.setAccessible(true); hit = f; break; } }
                else for (Method m : c.getDeclaredMethods()) if (m.getName().equals(p[3]) && !m.isBridge() && (p[4].startsWith("*") ? desc(m).startsWith(p[4].substring(1)) : desc(m).equals(p[4]))) { m.setAccessible(true); hit = m; break; }
            }
            if (hit != NONE) break;
        } catch (Throwable e) { /* nom suivant */ }
        found.put(key, hit);
        if (hit == NONE && names.containsKey(key)) System.out.println("[Breakout HUD] donnée absente : " + key);
        return hit;
    }
    Object get(String key, Object on, Object... args) {
        if (on == null && !key.equals("mc")) return null;
        Object m = find(key, on);
        if (m == NONE) return null;
        try { return m instanceof Field ? ((Field) m).get(on) : ((Method) m).invoke(on, args); }
        catch (Throwable e) { found.put(key, NONE); System.out.println("[Breakout HUD] " + key + " : " + (e.getCause() != null ? e.getCause() : e)); return null; }
    }
    double num(String key, Object on, double or, Object... args) { Object v = get(key, on, args); return v instanceof Number ? ((Number) v).doubleValue() : or; }
    boolean flag(String key, Object on) { return Boolean.TRUE.equals(get(key, on)); }

    Object player() { return get("player", get("mc", null)); }
    Object options() { return get("options", get("mc", null)); }

    /** Pile d'objets de l'inventaire, ou null si la case est vide. */
    Object stack(Object inventory, int slot) {
        Object s = get("slot", inventory, slot);
        return s == null || flag("empty", s) || get("item", s) == null ? null : s;
    }
    /** « item.minecraft.diamond_helmet » */
    String id(Object stack) { Object n = get("itemName", get("item", stack)); return n == null ? "" : n.toString(); }
}
