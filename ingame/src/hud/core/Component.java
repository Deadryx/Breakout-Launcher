package breakout.hud;

import java.lang.reflect.Method;

/** Texte d'un « Component » du jeu : seule méthode sans argument qui renvoie une chaîne, hors toString et assimilées. */
final class Component {
    static String text(Object c) throws Exception {
        String best = null;
        for (Class<?> k : c.getClass().getInterfaces()) best = scan(k, c, best);
        for (Class<?> k = c.getClass().getSuperclass(); best == null && k != null && k != Object.class; k = k.getSuperclass()) { best = scan(k, c, best); for (Class<?> i : k.getInterfaces()) best = scan(i, c, best); }
        return best == null ? "?" : best;
    }
    private static String scan(Class<?> k, Object c, String best) throws Exception {
        for (Method m : k.getMethods()) if (m.getParameterCount() == 0 && m.getReturnType() == String.class && !m.getName().equals("toString")) {
            m.setAccessible(true);
            String s = (String) m.invoke(c);
            if (s != null && !s.isEmpty() && (best == null || s.length() < best.length())) best = s;
        }
        return best;
    }
}
