package breakout.hud.boot;

import java.util.function.Consumer;

/** Point de passage entre le jeu et le HUD. Chargé par le chargeur racine : visible de toutes les classes, quel que soit le loader. */
public final class Hook {
    public static volatile Consumer<Class<?>> onFrame;
    public static volatile Consumer<Object> onGui;

    public static void frame(Class<?> from) {
        Consumer<Class<?>> f = onFrame;
        if (f != null) try { f.accept(from); } catch (Throwable t) { onFrame = null; fail(t); }
    }
    public static void gui(Object graphics) {
        Consumer<Object> f = onGui;
        if (f != null) try { f.accept(graphics); } catch (Throwable t) { onGui = null; fail(t); }
    }
    static void fail(Throwable t) { System.out.println("[Breakout HUD] HUD arrêté : " + t); t.printStackTrace(System.out); }
}
