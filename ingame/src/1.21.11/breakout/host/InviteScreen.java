package breakout.host;

import java.util.List;
import net.minecraft.class_11908;
import net.minecraft.class_1132;
import net.minecraft.class_2561;
import net.minecraft.class_332;
import net.minecraft.class_342;
import net.minecraft.class_3521;
import net.minecraft.class_4185;
import net.minecraft.class_437;

/** Écran d'invitation (1.21.11). */
public class InviteScreen extends class_437 {
    private final class_437 parent;
    private class_342 name;
    private class_4185 invite, code;
    private String typed = "";

    public InviteScreen(class_437 parent) {
        super(class_2561.method_43470("Inviter des amis"));
        this.parent = parent;
    }

    private static class_2561 text(String s) { return class_2561.method_43470(s); }

    @Override // init
    protected void method_25426() {
        int x = field_22789 / 2 - 100, y = field_22790 / 4;
        name = new class_342(field_22793, x, y + 11, 130, 20, text("Pseudo"));
        name.method_1880(16);
        name.method_1852(typed);
        method_37063(name);
        invite = method_37063(class_4185.method_46430(text("Inviter"), b -> sendInvite()).method_46434(x + 134, y + 11, 66, 20).method_46431());
        code = method_37063(class_4185.method_46430(text(""), b -> {
            if (Bridge.state.equals("ok")) {
                field_22787.field_1774.method_1455(Bridge.detail);
                Bridge.say("Code copié", false);
            } else open(null);
        }).method_46434(x, y + 36, 200, 20).method_46431());
        method_37063(class_4185.method_46430(text("Retour"), b -> method_25419()).method_46434(x, Math.min(y + 150, field_22790 - 24), 200, 20).method_46431());
        method_48265(name);
        Bridge.say("", false);
        method_25393();
    }

    @Override // tick
    public void method_25393() {
        typed = name.method_1882().trim();
        invite.field_22763 = typed.length() >= 2;
        Bridge.poll();
        boolean busy = Bridge.state.equals("connecting");
        code.method_25355(text(Bridge.state.equals("ok") ? "Copier le code : " + Bridge.detail : busy ? "Ouverture..." : "Ouvrir le monde et obtenir un code"));
        code.field_22763 = !busy;
    }

    private void sendInvite() {
        open(typed);
        name.method_1852("");
        method_25395(name); // redonne le focus au champ
    }

    private void open(String who) {
        class_1132 s = field_22787.method_1576();
        int port = 0;
        if (s != null && !s.method_3860()) {
            port = class_3521.method_15302();
            if (!s.method_3763(s.method_3790(), false, port)) s = null;
        }
        if (s == null) Bridge.say("Impossible d'ouvrir ce monde", true);
        else Bridge.open(port, who);
    }

    @Override // keyPressed
    public boolean method_25404(class_11908 key) {
        if ((key.comp_4795() == 257 || key.comp_4795() == 335) && name.method_25370() && invite.field_22763) {
            sendInvite();
            return true;
        }
        return super.method_25404(key);
    }

    @Override // close
    public void method_25419() { field_22787.method_1507(parent); }

    @Override // render
    public void method_25394(class_332 g, int mx, int my, float t) {
        super.method_25394(g, mx, my, t);
        int cx = field_22789 / 2, y = field_22790 / 4;
        g.method_25300(field_22793, "Inviter des amis", cx, y - 24, 0xFFFFFFFF);
        g.method_25303(field_22793, "Pseudo de ton ami (avec Breakout Launcher)", cx - 100, y, 0xFFA0A0A0);
        boolean down = Bridge.state.equals("error") && Bridge.message.isEmpty();
        int ly = y + 62;
        for (Object l : field_22793.method_1728(text(down ? Bridge.detail : Bridge.message), 300)) {
            g.method_35719(field_22793, (net.minecraft.class_5481) l, cx, ly, down || Bridge.failed ? 0xFFFF6B6B : 0xFFB79CFF);
            ly += 10;
        }
        ly += 4;
        List<String> list = Bridge.invited;
        for (int i = 0; i < Math.min(5, list.size()); i++, ly += 11) g.method_25300(field_22793, list.get(i), cx, ly, 0xFFE0E0E0);
    }
}
