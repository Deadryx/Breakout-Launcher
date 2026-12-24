package breakout.host;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Dialogue avec le launcher (127.0.0.1). Jamais sur le thread du jeu. */
public final class Bridge {
    private static final String[] CONF = System.getProperty("breakout.bridge", "").split(":");
    private static final ExecutorService POOL = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "Breakout bridge");
        t.setDaemon(true);
        return t;
    });

    /** off, connecting, ok, error */
    public static volatile String state = "off";
    /** Code du monde, ou texte de l'erreur. */
    public static volatile String detail = "";
    public static volatile List<String> invited = new ArrayList<>();
    public static volatile String message = "";
    public static volatile boolean failed;
    private static volatile long last;

    private Bridge() {}

    public static boolean available() { return CONF.length == 2; }

    /** Rafraîchit l'état au plus une fois par seconde. */
    public static void poll() {
        long now = System.currentTimeMillis();
        if (now - last < 1000) return;
        last = now;
        POOL.execute(Bridge::refresh);
    }

    /** Signale le monde ouvert puis invite éventuellement un joueur. */
    public static void open(int port, String name) {
        say(name == null ? "Ouverture du monde..." : "Invitation de " + name + "...", false);
        POOL.execute(() -> {
            try {
                if (port > 0) call("POST", "/open", String.valueOf(port));
                if (name != null) say("Invitation envoyée à " + call("POST", "/invite", name), false);
                else say("", false);
            } catch (Exception e) {
                say(e.getMessage() == null ? "Launcher injoignable" : e.getMessage(), true);
            }
            refresh();
        });
    }

    public static void say(String text, boolean error) { message = text; failed = error; }

    private static void refresh() {
        try {
            String[] l = call("GET", "/state", null).split("\n", -1);
            List<String> list = new ArrayList<>();
            for (int i = 2; i < l.length; i++) if (!l[i].isEmpty()) list.add(l[i]);
            detail = l.length > 1 ? l[1] : "";
            invited = list;
            state = l[0];
        } catch (Exception e) {
            state = "error";
            detail = "Breakout Launcher est fermé";
        }
    }

    private static String call(String method, String path, String body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + CONF[0] + path).openConnection(Proxy.NO_PROXY);
        c.setRequestMethod(method);
        c.setRequestProperty("X-Breakout", CONF[1]);
        c.setConnectTimeout(3000);
        c.setReadTimeout(30000);
        if (body != null) {
            c.setDoOutput(true);
            c.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
        }
        int code = c.getResponseCode();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream()) {
            byte[] b = new byte[1024];
            for (int n; in != null && (n = in.read(b)) > 0; ) out.write(b, 0, n);
        }
        String text = new String(out.toByteArray(), StandardCharsets.UTF_8);
        if (code >= 400) throw new Exception(text.isEmpty() ? "Launcher injoignable" : text);
        return text;
    }
}
