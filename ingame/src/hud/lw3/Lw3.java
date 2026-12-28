package breakout.hud;

import java.nio.*;
import org.lwjgl.glfw.GLFW;
import org.lwjgl.opengl.*;

/** LWJGL 3 : Minecraft 1.13 à 1.21.11. */
final class Lw3 extends GlScreen {
    private int tex, prog, vao, vbo, uSize;
    private boolean init, core, samplers;
    private long win;
    private FloatBuffer buf;
    private final int[] w = new int[1], h = new int[1], keep = new int[24];
    private final boolean[] on = new boolean[8];
    private static final int[] CAPS = { GL11.GL_BLEND, GL11.GL_DEPTH_TEST, GL11.GL_CULL_FACE, GL11.GL_SCISSOR_TEST, GL11.GL_STENCIL_TEST, GL11.GL_COLOR_LOGIC_OP, GL30.GL_FRAMEBUFFER_SRGB, GL11.GL_POLYGON_OFFSET_FILL };

    Lw3(Config c) { super(c); }
    private static int get(int k) { return GL11.glGetInteger(k); }
    private static int shader(int type, String src) {
        int s = GL20.glCreateShader(type);
        GL20.glShaderSource(s, src); GL20.glCompileShader(s);
        if (GL20.glGetShaderi(s, GL20.GL_COMPILE_STATUS) == 0) throw new IllegalStateException(GL20.glGetShaderInfoLog(s, 500));
        return s;
    }
    boolean open() {
        win = GLFW.glfwGetCurrentContext();
        if (win == 0 || !always() && GLFW.glfwGetInputMode(win, GLFW.GLFW_CURSOR) != GLFW.GLFW_CURSOR_DISABLED) return false;
        GLFW.glfwGetFramebufferSize(win, w, h);
        fw = w[0]; fh = h[0];
        if (fh < 100) return false;
        if (!init) {
            init = true;
            GLCapabilities c = GL.getCapabilities();
            core = c.OpenGL32 && (get(GL32.GL_CONTEXT_PROFILE_MASK) & GL32.GL_CONTEXT_CORE_PROFILE_BIT) != 0;
            samplers = c.OpenGL33;
        }
        if (core) save(); else { GL11.glPushAttrib(GL11.GL_ALL_ATTRIB_BITS); GL11.glPushClientAttrib(-1); keep[0] = get(GL20.GL_CURRENT_PROGRAM); keep[7] = get(GL15.GL_ARRAY_BUFFER_BINDING); GL20.glUseProgram(0); GL13.glActiveTexture(GL13.GL_TEXTURE1); GL11.glDisable(GL11.GL_TEXTURE_2D); GL13.glActiveTexture(GL13.GL_TEXTURE0); GL11.glEnable(GL11.GL_TEXTURE_2D); }
        if (tex == 0) {
            tex = GL11.glGenTextures();
            GL11.glBindTexture(GL11.GL_TEXTURE_2D, tex);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_NEAREST);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MAG_FILTER, GL11.GL_NEAREST);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL12.GL_TEXTURE_MAX_LEVEL, 0);
            GL11.glTexImage2D(GL11.GL_TEXTURE_2D, 0, GL11.GL_RGBA8, ATLAS, ATLAS, 0, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, (ByteBuffer) null);
            if (core) build();
        } else GL11.glBindTexture(GL11.GL_TEXTURE_2D, tex);
        return true;
    }
    private void build() {
        prog = GL20.glCreateProgram();
        int a = shader(GL20.GL_VERTEX_SHADER, "#version 150\nin vec2 p;in vec2 t;in vec4 c;uniform vec2 s;out vec2 u;out vec4 k;void main(){u=t;k=c;gl_Position=vec4(p.x/s.x*2.0-1.0,1.0-p.y/s.y*2.0,0.0,1.0);}");
        int b = shader(GL20.GL_FRAGMENT_SHADER, "#version 150\nin vec2 u;in vec4 k;uniform sampler2D x;out vec4 o;void main(){o=texture(x,u)*k;}");
        GL20.glAttachShader(prog, a); GL20.glAttachShader(prog, b);
        GL20.glBindAttribLocation(prog, 0, "p"); GL20.glBindAttribLocation(prog, 1, "t"); GL20.glBindAttribLocation(prog, 2, "c");
        GL20.glLinkProgram(prog); GL20.glDeleteShader(a); GL20.glDeleteShader(b);
        uSize = GL20.glGetUniformLocation(prog, "s");
        vao = GL30.glGenVertexArrays(); vbo = GL15.glGenBuffers();
        GL30.glBindVertexArray(vao); GL15.glBindBuffer(GL15.GL_ARRAY_BUFFER, vbo);
        int[] size = { 2, 2, 4 }, off = { 0, 8, 16 };
        for (int i = 0; i < 3; i++) { GL20.glEnableVertexAttribArray(i); GL20.glVertexAttribPointer(i, size[i], GL11.GL_FLOAT, false, 32, off[i]); }
    }
    private final int[] view = new int[4], mask = new int[4];
    private void save() {
        keep[0] = get(GL20.GL_CURRENT_PROGRAM); keep[1] = get(GL30.GL_VERTEX_ARRAY_BINDING); keep[2] = get(GL13.GL_ACTIVE_TEXTURE);
        GL13.glActiveTexture(GL13.GL_TEXTURE0);
        keep[3] = get(GL11.GL_TEXTURE_BINDING_2D); keep[4] = samplers ? get(GL33.GL_SAMPLER_BINDING) : 0;
        keep[5] = get(GL30.GL_DRAW_FRAMEBUFFER_BINDING); keep[6] = get(GL21.GL_PIXEL_UNPACK_BUFFER_BINDING); keep[7] = get(GL15.GL_ARRAY_BUFFER_BINDING);
        keep[8] = get(GL14.GL_BLEND_SRC_RGB); keep[9] = get(GL14.GL_BLEND_DST_RGB); keep[10] = get(GL14.GL_BLEND_SRC_ALPHA); keep[11] = get(GL14.GL_BLEND_DST_ALPHA);
        keep[12] = get(GL20.GL_BLEND_EQUATION_RGB); keep[13] = get(GL20.GL_BLEND_EQUATION_ALPHA);
        keep[14] = get(GL11.GL_UNPACK_ALIGNMENT); keep[15] = get(GL11.GL_UNPACK_ROW_LENGTH); keep[16] = get(GL11.GL_UNPACK_SKIP_ROWS); keep[17] = get(GL11.GL_UNPACK_SKIP_PIXELS);
        GL11.glGetIntegerv(GL11.GL_VIEWPORT, view); GL11.glGetIntegerv(GL11.GL_COLOR_WRITEMASK, mask); GL11.glGetIntegerv(GL11.GL_POLYGON_MODE, w);
        keep[18] = w[0];
        for (int i = 0; i < CAPS.length; i++) on[i] = GL11.glIsEnabled(CAPS[i]);
        if (samplers) GL33.glBindSampler(0, 0);
    }
    void upload(ByteBuffer b, int x, int y, int uw, int uh) {
        if (core) GL15.glBindBuffer(GL21.GL_PIXEL_UNPACK_BUFFER, 0);
        GL11.glPixelStorei(GL11.GL_UNPACK_ALIGNMENT, 1); GL11.glPixelStorei(GL11.GL_UNPACK_ROW_LENGTH, 0); GL11.glPixelStorei(GL11.GL_UNPACK_SKIP_ROWS, 0); GL11.glPixelStorei(GL11.GL_UNPACK_SKIP_PIXELS, 0);
        GL11.glTexSubImage2D(GL11.GL_TEXTURE_2D, 0, x, y, uw, uh, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, b);
    }
    void flush() {
        for (int c : CAPS) GL11.glDisable(c);
        GL11.glEnable(GL11.GL_BLEND); GL14.glBlendFuncSeparate(GL11.GL_SRC_ALPHA, GL11.GL_ONE_MINUS_SRC_ALPHA, GL11.GL_ONE, GL11.GL_ONE_MINUS_SRC_ALPHA);
        GL20.glBlendEquationSeparate(GL14.GL_FUNC_ADD, GL14.GL_FUNC_ADD);
        GL11.glColorMask(true, true, true, true); GL11.glPolygonMode(GL11.GL_FRONT_AND_BACK, GL11.GL_FILL);
        GL11.glViewport(0, 0, fw, fh);
        if (!core) { old(); return; }
        GL30.glBindFramebuffer(GL30.GL_DRAW_FRAMEBUFFER, 0);
        GL20.glUseProgram(prog); GL20.glUniform2f(uSize, fw, fh);
        GL30.glBindVertexArray(vao); GL15.glBindBuffer(GL15.GL_ARRAY_BUFFER, vbo);
        if (buf == null || buf.capacity() < n) buf = ByteBuffer.allocateDirect(v.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        ((Buffer) buf).clear(); buf.put(v, 0, n); ((Buffer) buf).flip();
        GL15.glBufferData(GL15.GL_ARRAY_BUFFER, buf, GL15.GL_STREAM_DRAW);
        GL11.glDrawArrays(GL11.GL_TRIANGLES, 0, n / 8);
    }
    /** 1.13 à 1.16.5 : ancien OpenGL. */
    private void old() {
        for (int c : new int[] { GL11.GL_LIGHTING, GL11.GL_FOG, GL11.GL_ALPHA_TEST, GL11.GL_TEXTURE_GEN_S, GL11.GL_TEXTURE_GEN_T }) GL11.glDisable(c);
        GL11.glTexEnvi(GL11.GL_TEXTURE_ENV, GL11.GL_TEXTURE_ENV_MODE, GL11.GL_MODULATE);
        for (int m : new int[] { GL11.GL_TEXTURE, GL11.GL_MODELVIEW, GL11.GL_PROJECTION }) { GL11.glMatrixMode(m); GL11.glPushMatrix(); GL11.glLoadIdentity(); }
        GL11.glOrtho(0, fw, fh, 0, -1, 1);
        GL11.glBegin(GL11.GL_TRIANGLES);
        for (int i = 0; i < n; i += 8) { GL11.glColor4f(v[i + 4], v[i + 5], v[i + 6], v[i + 7]); GL11.glTexCoord2f(v[i + 2], v[i + 3]); GL11.glVertex2f(v[i], v[i + 1]); }
        GL11.glEnd();
        for (int m : new int[] { GL11.GL_PROJECTION, GL11.GL_MODELVIEW, GL11.GL_TEXTURE }) { GL11.glMatrixMode(m); GL11.glPopMatrix(); }
    }
    void close() {
        if (!core) { GL20.glUseProgram(keep[0]); GL15.glBindBuffer(GL15.GL_ARRAY_BUFFER, keep[7]); GL11.glPopClientAttrib(); GL11.glPopAttrib(); return; }
        for (int i = 0; i < CAPS.length; i++) if (on[i]) GL11.glEnable(CAPS[i]); else GL11.glDisable(CAPS[i]);
        GL14.glBlendFuncSeparate(keep[8], keep[9], keep[10], keep[11]); GL20.glBlendEquationSeparate(keep[12], keep[13]);
        GL11.glPixelStorei(GL11.GL_UNPACK_ALIGNMENT, keep[14]); GL11.glPixelStorei(GL11.GL_UNPACK_ROW_LENGTH, keep[15]); GL11.glPixelStorei(GL11.GL_UNPACK_SKIP_ROWS, keep[16]); GL11.glPixelStorei(GL11.GL_UNPACK_SKIP_PIXELS, keep[17]);
        GL11.glPolygonMode(GL11.GL_FRONT_AND_BACK, keep[18]);
        GL11.glColorMask(mask[0] != 0, mask[1] != 0, mask[2] != 0, mask[3] != 0);
        GL11.glViewport(view[0], view[1], view[2], view[3]);
        GL15.glBindBuffer(GL21.GL_PIXEL_UNPACK_BUFFER, keep[6]);
        GL30.glBindVertexArray(keep[1]); GL15.glBindBuffer(GL15.GL_ARRAY_BUFFER, keep[7]);
        GL11.glBindTexture(GL11.GL_TEXTURE_2D, keep[3]);
        if (samplers) GL33.glBindSampler(0, keep[4]);
        GL13.glActiveTexture(keep[2]);
        GL30.glBindFramebuffer(GL30.GL_DRAW_FRAMEBUFFER, keep[5]);
        GL20.glUseProgram(keep[0]);
    }
    private static final int[] K = { GLFW.GLFW_KEY_W, GLFW.GLFW_KEY_A, GLFW.GLFW_KEY_S, GLFW.GLFW_KEY_D, GLFW.GLFW_KEY_SPACE };
    public boolean key(int i) { return i < 5 ? GLFW.glfwGetKey(win, K[i]) == 1 : GLFW.glfwGetMouseButton(win, i - 5) == 1; }
    public String keyName(int c) { return GLFW.glfwGetKeyName(c, 0); }
    private final double[] mx = new double[1], my = new double[1];
    public float[] mouse() {
        if (win == 0 || fh <= 0) return null;
        GLFW.glfwGetCursorPos(win, mx, my);
        float u = fh / 360f;
        return new float[] { (float) (mx[0] / u), (float) (my[0] / u) };
    }
    public boolean mouseFree() { return win != 0 && GLFW.glfwGetInputMode(win, GLFW.GLFW_CURSOR) != GLFW.GLFW_CURSOR_DISABLED; }
    public boolean keyCode(int code) {
        if (code <= 0) return false;
        long w = win != 0 ? win : GLFW.glfwGetCurrentContext();
        return w != 0 && GLFW.glfwGetKey(w, code) == 1;
    }
}
