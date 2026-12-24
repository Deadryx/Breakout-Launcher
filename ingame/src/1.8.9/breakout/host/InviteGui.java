package breakout.host;

import java.io.IOException;
import java.util.List;
import net.minecraft.client.gui.GuiButton;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.gui.GuiTextField;
import net.minecraft.server.integrated.IntegratedServer;

/** Écran d'invitation (1.8.9). */
public class InviteGui extends GuiScreen {
    private final GuiScreen parent;
    private GuiTextField name;
    private GuiButton invite, code;
    private String typed = "";

    public InviteGui(GuiScreen parent) { this.parent = parent; }

    @Override // initGui
    public void func_73866_w_() {
        int x = field_146294_l / 2 - 100, y = field_146295_m / 4;
        name = new GuiTextField(0, field_146289_q, x + 1, y + 12, 128, 18);
        name.func_146203_f(16);
        name.func_146180_a(typed);
        name.func_146195_b(true);
        name.func_146205_d(false); // garde toujours le focus
        field_146292_n.clear();
        field_146292_n.add(invite = new GuiButton(1, x + 134, y + 11, 66, 20, "Inviter"));
        field_146292_n.add(code = new GuiButton(2, x, y + 36, 200, 20, ""));
        field_146292_n.add(new GuiButton(3, x, Math.min(y + 150, field_146295_m - 24), 200, 20, "Retour"));
        Bridge.say("", false);
        func_73876_c();
    }

    @Override // updateScreen
    public void func_73876_c() {
        name.func_146178_a();
        typed = name.func_146179_b().trim();
        invite.field_146124_l = typed.length() >= 2;
        Bridge.poll();
        boolean ok = Bridge.state.equals("ok");
        code.field_146126_j = ok ? "Copier le code : " + Bridge.detail : Bridge.state.equals("connecting") ? "Ouverture..." : "Ouvrir le monde et obtenir un code";
        code.field_146124_l = !Bridge.state.equals("connecting");
    }

    /** Ouvre le monde si besoin ; renvoie son port, 0 s'il était déjà ouvert, -1 en cas d'échec. */
    private int publish() {
        IntegratedServer s = field_146297_k.func_71401_C();
        if (s == null) return -1;
        if (s.func_71344_c()) return 0;
        String port = s.func_71206_a(s.func_71265_f(), false);
        return port == null ? -1 : Integer.parseInt(port);
    }

    private void open(String who) {
        int port = publish();
        if (port < 0) Bridge.say("Impossible d'ouvrir ce monde", true);
        else Bridge.open(port, who);
    }

    @Override // actionPerformed
    protected void func_146284_a(GuiButton b) throws IOException {
        if (b.field_146127_k == 1) {
            open(typed);
            name.func_146180_a("");
        } else if (b.field_146127_k == 2) {
            if (Bridge.state.equals("ok")) {
                func_146275_d(Bridge.detail);
                Bridge.say("Code copié", false);
            } else open(null);
        } else field_146297_k.func_147108_a(parent);
    }

    @Override // keyTyped
    protected void func_73869_a(char c, int key) throws IOException {
        if (key == 1) field_146297_k.func_147108_a(parent);
        else if ((key == 28 || key == 156) && invite.field_146124_l) func_146284_a(invite);
        else name.func_146201_a(c, key);
    }

    @Override // mouseClicked
    protected void func_73864_a(int mx, int my, int button) throws IOException {
        super.func_73864_a(mx, my, button);
        name.func_146192_a(mx, my, button);
    }

    @Override // drawScreen
    public void func_73863_a(int mx, int my, float t) {
        func_146276_q_();
        int cx = field_146294_l / 2, y = field_146295_m / 4;
        func_73732_a(field_146289_q, "Inviter des amis", cx, y - 24, 0xFFFFFF);
        func_73731_b(field_146289_q, "Pseudo de ton ami (avec Breakout Launcher)", cx - 100, y, 0xA0A0A0);
        name.func_146194_f();
        int ly = y + 62;
        String msg = Bridge.state.equals("error") && Bridge.message.isEmpty() ? Bridge.detail : Bridge.message;
        boolean bad = Bridge.failed || Bridge.state.equals("error") && Bridge.message.isEmpty();
        for (Object l : field_146289_q.func_78271_c(msg, 300)) {
            func_73732_a(field_146289_q, (String) l, cx, ly, bad ? 0xFF6B6B : 0xB79CFF);
            ly += 10;
        }
        ly += 4;
        List<String> list = Bridge.invited;
        for (int i = 0; i < Math.min(5, list.size()); i++, ly += 11) func_73732_a(field_146289_q, list.get(i), cx, ly, 0xE0E0E0);
        super.func_73863_a(mx, my, t);
    }
}
