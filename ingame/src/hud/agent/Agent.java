package breakout.hud.agent;

import breakout.hud.boot.Hook;
import java.io.*;
import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.security.ProtectionDomain;
import java.util.*;
import java.util.function.Consumer;
import java.util.jar.JarFile;
import org.objectweb.asm.*;

/** Mod HUD Breakout. Un seul fichier pour toutes les versions : il se branche sur l'affichage de l'image, pas sur un loader. */
public final class Agent {
    /** args : dossier contenant boot.jar, core.jar et hud.cfg */
    public static void premain(String args, Instrumentation inst) {
        try {
            inst.appendToBootstrapClassLoaderSearch(new JarFile(new File(args, "boot.jar")));
            Start.run(args, inst);
        } catch (Throwable t) { System.out.println("[Breakout HUD] non démarré : " + t); }
    }

    /** À part : Hook n'est trouvable qu'après l'ajout de boot.jar. */
    static final class Start {
        static Object core;
        static Method gui, frame;

        static Object core(String dir, Class<?> from, ClassLoader game) throws Exception {
            if (core == null) {
                ClassLoader parent = from.getClassLoader();
                Class<?> c = new URLClassLoader(new URL[] { new File(dir, "core.jar").toURI().toURL() }, parent).loadClass("breakout.hud.Hud");
                core = c.getConstructor(File.class, Class.class, ClassLoader.class).newInstance(new File(dir), from, game);
                gui = c.getMethod("gui", Object.class);
                frame = c.getMethod("frame");
            }
            return core;
        }
        /** Noms possibles de la classe principale du jeu (« mc » dans le fichier de noms), vide si inconnue. */
        static Set<String> mainClass(String dir) {
            Set<String> s = new HashSet<>();
            try {
                String names = null;
                for (String l : lines(new File(dir, "hud.cfg"))) if (l.startsWith("names=")) names = l.substring(6);
                if (names != null) for (String l : lines(new File(names))) if (l.startsWith("mc\t")) s.add(l.split("\t")[2]);
            } catch (Exception e) { /* seuls les éléments sans données du jeu marcheront */ }
            return s;
        }
        static List<String> lines(File f) throws IOException { return java.nio.file.Files.readAllLines(f.toPath(), java.nio.charset.StandardCharsets.UTF_8); }

        static void run(final String dir, final Instrumentation inst) {
            final boolean[] nativeGui = { false };
            final Set<String> main = mainClass(dir);
            final Thread[] thread = { null };
            final ClassLoader[] game = { null };
            Hook.onFrame = new Consumer<Class<?>>() { public void accept(Class<?> from) {
                if (nativeGui[0]) { Hook.onFrame = null; return; }
                // Forge et NeoForge affichent leur propre fenêtre de chargement, depuis un autre fil : toucher aux classes du jeu à ce moment
                // le ferait planter. On attend une image demandée par Minecraft lui-même, puis on reste sur ce fil.
                if (!main.isEmpty()) {
                    if (thread[0] == null) {
                        boolean in = false;
                        for (StackTraceElement e : new Throwable().getStackTrace()) if (main.contains(e.getClassName())) { in = true; break; }
                        if (!in) return;
                        for (Class<?> c : inst.getAllLoadedClasses()) if (main.contains(c.getName())) { game[0] = c.getClassLoader(); break; }
                        thread[0] = Thread.currentThread();
                    } else if (thread[0] != Thread.currentThread()) return;
                }
                try { Object c = core(dir, from, game[0]); frame.invoke(c); } catch (Exception e) { throw new RuntimeException(e.getCause() != null ? e.getCause() : e); }
            } };
            Hook.onGui = new Consumer<Object>() { public void accept(Object g) {
                try { Object c = core(dir, g.getClass(), g.getClass().getClassLoader()); gui.invoke(c, g); } catch (Exception e) { throw new RuntimeException(e.getCause() != null ? e.getCause() : e); }
            } };
            inst.addTransformer(new ClassFileTransformer() {
                public byte[] transform(ClassLoader l, String name, Class<?> c, ProtectionDomain d, byte[] b) {
                    if (name == null) return null;
                    try {
                        if (name.equals("org/lwjgl/glfw/GLFW")) return patch(b, name, "glfwSwapBuffers", "(J)V", false);
                        if (name.equals("org/lwjgl/opengl/Display")) return patch(b, name, "update", "(Z)V", false);
                        // 26.1 et plus : le jeu peut afficher avec Vulkan, on dessine donc avec ses propres outils
                        if (name.equals("net/minecraft/client/gui/Hud") || name.equals("net/minecraft/client/gui/Gui")) { byte[] r = patch(b, name, "extractRenderState", null, true); if (r != null) nativeGui[0] = true; return r; }
                    } catch (Throwable t) { System.out.println("[Breakout HUD] " + name + " : " + t); }
                    return null;
                }
            });
        }
        static byte[] patch(byte[] b, final String owner, final String method, final String desc, final boolean atEnd) {
            final boolean[] hit = { false };
            ClassReader r = new ClassReader(b);
            ClassWriter w = new ClassWriter(r, 0);
            r.accept(new ClassVisitor(Opcodes.ASM9, w) {
                @Override public MethodVisitor visitMethod(int acc, String n, String d, String s, String[] ex) {
                    MethodVisitor v = super.visitMethod(acc, n, d, s, ex);
                    if (!n.equals(method) || (desc != null ? !d.equals(desc) : !d.startsWith("(Lnet/minecraft/client/gui/GuiGraphics"))) return v;
                    hit[0] = true;
                    return new MethodVisitor(Opcodes.ASM9, v) {
                        @Override public void visitCode() {
                            super.visitCode();
                            if (atEnd) return;
                            super.visitLdcInsn(Type.getObjectType(owner));
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, "breakout/hud/boot/Hook", "frame", "(Ljava/lang/Class;)V", false);
                        }
                        @Override public void visitInsn(int op) {
                            if (atEnd && op == Opcodes.RETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, "breakout/hud/boot/Hook", "gui", "(Ljava/lang/Object;)V", false);
                            }
                            super.visitInsn(op);
                        }
                        @Override public void visitMaxs(int st, int lo) { super.visitMaxs(st + 1, lo); }
                    };
                }
            }, 0);
            return hit[0] ? w.toByteArray() : null;
        }
    }
}
