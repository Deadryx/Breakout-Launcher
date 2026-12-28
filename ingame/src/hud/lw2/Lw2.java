package breakout.hud;

import java.nio.ByteBuffer;
import org.lwjgl.input.Keyboard;
import org.lwjgl.input.Mouse;
import org.lwjgl.opengl.*;

/** LWJGL 2 : Minecraft jusqu'à 1.12.2. */
final class Lw2 extends GlScreen {
    private int tex;
    Lw2(Config c) { super(c); }
    boolean open() {
        if (!Mouse.isGrabbed() && !always() || Display.getHeight() < 100) return false;
        fw = Display.getWidth(); fh = Display.getHeight();
        GL11.glPushAttrib(GL11.GL_ALL_ATTRIB_BITS);
        GL11.glPushClientAttrib(-1);
        boolean gl2 = GLContext.getCapabilities().OpenGL20;
        prog = gl2 ? GL11.glGetInteger(GL20.GL_CURRENT_PROGRAM) : 0;
        if (gl2) GL20.glUseProgram(0);
        GL13.glActiveTexture(GL13.GL_TEXTURE1); GL11.glDisable(GL11.GL_TEXTURE_2D);
        GL13.glActiveTexture(GL13.GL_TEXTURE0); GL11.glEnable(GL11.GL_TEXTURE_2D);
        if (tex == 0) {
            tex = GL11.glGenTextures();
            GL11.glBindTexture(GL11.GL_TEXTURE_2D, tex);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_NEAREST);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MAG_FILTER, GL11.GL_NEAREST);
            GL11.glTexImage2D(GL11.GL_TEXTURE_2D, 0, GL11.GL_RGBA8, ATLAS, ATLAS, 0, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, (ByteBuffer) null);
        } else GL11.glBindTexture(GL11.GL_TEXTURE_2D, tex);
        return true;
    }
    private int prog;
    void upload(ByteBuffer b, int x, int y, int w, int h) {
        GL11.glPixelStorei(GL11.GL_UNPACK_ALIGNMENT, 1); GL11.glPixelStorei(GL11.GL_UNPACK_ROW_LENGTH, 0); GL11.glPixelStorei(GL11.GL_UNPACK_SKIP_ROWS, 0); GL11.glPixelStorei(GL11.GL_UNPACK_SKIP_PIXELS, 0);
        GL11.glTexSubImage2D(GL11.GL_TEXTURE_2D, 0, x, y, w, h, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, b);
    }
    void flush() {
        GL11.glViewport(0, 0, fw, fh);
        for (int c : new int[] { GL11.GL_LIGHTING, GL11.GL_FOG, GL11.GL_DEPTH_TEST, GL11.GL_CULL_FACE, GL11.GL_ALPHA_TEST, GL11.GL_SCISSOR_TEST, GL11.GL_STENCIL_TEST, GL11.GL_COLOR_LOGIC_OP, GL11.GL_TEXTURE_GEN_S, GL11.GL_TEXTURE_GEN_T }) GL11.glDisable(c);
        GL11.glEnable(GL11.GL_BLEND); GL11.glBlendFunc(GL11.GL_SRC_ALPHA, GL11.GL_ONE_MINUS_SRC_ALPHA);
        GL11.glColorMask(true, true, true, true);
        GL11.glPolygonMode(GL11.GL_FRONT_AND_BACK, GL11.GL_FILL);
        GL11.glTexEnvi(GL11.GL_TEXTURE_ENV, GL11.GL_TEXTURE_ENV_MODE, GL11.GL_MODULATE);
        for (int m : new int[] { GL11.GL_TEXTURE, GL11.GL_MODELVIEW, GL11.GL_PROJECTION }) { GL11.glMatrixMode(m); GL11.glPushMatrix(); GL11.glLoadIdentity(); }
        GL11.glOrtho(0, fw, fh, 0, -1, 1);
        GL11.glBegin(GL11.GL_TRIANGLES);
        for (int i = 0; i < n; i += 8) { GL11.glColor4f(v[i + 4], v[i + 5], v[i + 6], v[i + 7]); GL11.glTexCoord2f(v[i + 2], v[i + 3]); GL11.glVertex2f(v[i], v[i + 1]); }
        GL11.glEnd();
        for (int m : new int[] { GL11.GL_PROJECTION, GL11.GL_MODELVIEW, GL11.GL_TEXTURE }) { GL11.glMatrixMode(m); GL11.glPopMatrix(); }
    }
    void close() {
        if (GLContext.getCapabilities().OpenGL20) GL20.glUseProgram(prog);
        GL11.glPopClientAttrib(); GL11.glPopAttrib();
    }
    private static final int[] K = { Keyboard.KEY_W, Keyboard.KEY_A, Keyboard.KEY_S, Keyboard.KEY_D, Keyboard.KEY_SPACE };
    public boolean key(int i) { return i < 5 ? Keyboard.isKeyDown(K[i]) : Mouse.isButtonDown(i - 5); }
    public String keyName(int c) { return c < Keyboard.KEYBOARD_SIZE ? Keyboard.getKeyName(c) : null; }
    public float[] mouse() {
        if (fh <= 0) return null;
        float u = fh / 360f;
        return new float[] { Mouse.getX() / u, (fh - Mouse.getY()) / u };
    }
    public boolean mouseFree() { return !Mouse.isGrabbed(); }
    public boolean keyCode(int code) { return code > 0 && code < Keyboard.KEYBOARD_SIZE && Keyboard.isKeyDown(code); }
}
