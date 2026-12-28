package breakout.hud;

import java.lang.reflect.*;

/** Dessin par l'interface du jeu (26.1 et plus) : marche avec OpenGL comme avec Vulkan. */
final class NativeScreen implements Screen {
    Object graphics;
    private final Game game;
    private final Method fill, text, item, pose, gw, gh, width;
    private Method push, pop, scale, move;
    private final Object font;
    private Object m;
    private float k, w;

    NativeScreen(Class<?> g, Game game) throws Exception {
        this.game = game;
        ClassLoader l = g.getClassLoader();
        Class<?> fc = Class.forName("net.minecraft.client.gui.Font", false, l), sc = Class.forName("net.minecraft.world.item.ItemStack", false, l);
        fill = g.getMethod("fill", int.class, int.class, int.class, int.class, int.class);
        text = g.getMethod("text", fc, String.class, int.class, int.class, int.class, boolean.class);
        item = g.getMethod("item", sc, int.class, int.class);
        pose = g.getMethod("pose"); gw = g.getMethod("guiWidth"); gh = g.getMethod("guiHeight");
        width = fc.getMethod("width", String.class);
        Object mc = game.get("mc", null), f = null;
        for (Field x : mc.getClass().getDeclaredFields()) if (x.getType() == fc) { x.setAccessible(true); f = x.get(mc); break; }
        font = f;
    }
    private static Object call(Method m, Object on, Object... a) { try { return m.invoke(on, a); } catch (Exception e) { throw new RuntimeException(e.getCause() != null ? e.getCause() : e); } }
    /** Interface masquée (F1). Le réglage a changé de place selon les versions. */
    private boolean hidden() {
        try { Object mc = game.get("mc", null), gui = mc.getClass().getField("gui").get(mc), hud = gui.getClass().getField("hud").get(gui); return (Boolean) hud.getClass().getMethod("isHidden").invoke(hud); }
        catch (Exception e) { return false; }
    }
    public boolean begin() {
        if (hidden()) return false;
        m = call(pose, graphics);
        if (push == null) try {
            Class<?> c = m.getClass();
            push = c.getMethod("pushMatrix"); pop = c.getMethod("popMatrix"); scale = c.getMethod("scale", float.class, float.class); move = c.getMethod("translate", float.class, float.class);
        } catch (NoSuchMethodException e) { throw new RuntimeException(e); }
        k = (Integer) call(gh, graphics) / 360f;
        w = (Integer) call(gw, graphics) / k;
        call(push, m);
        return true;
    }
    public float width() { return w; }
    public void scale(float x, float y, float s) { call(pop, m); call(push, m); call(move, m, x * k, y * k); call(scale, m, s * k, s * k); }
    public void rect(float x, float y, float rw, float rh, int c) {
        boolean whole = x == (int) x && y == (int) y && rw == (int) rw && rh == (int) rh;
        if (whole) { call(fill, graphics, (int) x, (int) y, (int) (x + rw), (int) (y + rh), c); return; }
        call(push, m); call(scale, m, .125f, .125f);
        call(fill, graphics, Math.round(x * 8), Math.round(y * 8), Math.round((x + rw) * 8), Math.round((y + rh) * 8), c);
        call(pop, m);
    }
    public void text(String s, float x, float y, int c) { call(text, graphics, font, s, Math.round(x), Math.round(y), c, true); }
    public int textWidth(String s) { return (Integer) call(width, font, s); }
    public boolean item(Object st, String id, float x, float y) { call(item, graphics, st, Math.round(x), Math.round(y)); return true; }
    public boolean image(String id, Png p, float x, float y, float w, float h) { return false; }
    public void end() { call(pop, m); }
    public boolean key(int i) { return false; }
    public String keyName(int c) { return null; }
    public float[] mouse() { return null; }
    public boolean mouseFree() { return false; }
    public boolean keyCode(int code) { return false; }
}
