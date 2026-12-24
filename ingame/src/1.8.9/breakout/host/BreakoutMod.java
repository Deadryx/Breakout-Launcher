package breakout.host;

import net.minecraft.client.gui.GuiButton;
import net.minecraft.client.gui.GuiIngameMenu;
import net.minecraft.client.Minecraft;
import net.minecraftforge.client.event.GuiScreenEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.common.event.FMLInitializationEvent;
import net.minecraftforge.fml.common.eventhandler.EventPriority;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;

/** Ajoute « Inviter des amis » au menu Échap. Noms SRG : compilé sans ForgeGradle (voir ingame/build.sh). */
@Mod(modid = "breakouthost", name = "Breakout", version = "1.0", clientSideOnly = true, acceptableRemoteVersions = "*")
public class BreakoutMod {
    private static final int ID = 0xB4EA;

    @Mod.EventHandler
    public void init(FMLInitializationEvent e) {
        if (Bridge.available()) MinecraftForge.EVENT_BUS.register(this);
    }

    @SubscribeEvent(priority = EventPriority.LOWEST)
    public void onInit(GuiScreenEvent.InitGuiEvent.Post e) {
        if (!(e.gui instanceof GuiIngameMenu) || !Minecraft.func_71410_x().func_71356_B()) return;
        int x = e.gui.field_146294_l / 2 - 100, bottom = 0;
        for (GuiButton b : e.buttonList) {
            // seulement la colonne centrale : d'autres mods posent des boutons sur les côtés
            if (b.field_146128_h < x + 200 && b.field_146128_h + b.field_146120_f > x) bottom = Math.max(bottom, b.field_146129_i + b.field_146121_g);
        }
        e.buttonList.add(new GuiButton(ID, x, Math.min(bottom + 4, e.gui.field_146295_m - 22), 200, 20, "Inviter des amis"));
    }

    @SubscribeEvent
    public void onClick(GuiScreenEvent.ActionPerformedEvent.Pre e) {
        if (!(e.gui instanceof GuiIngameMenu) || e.button.field_146127_k != ID) return;
        e.setCanceled(true);
        Minecraft.func_71410_x().func_147108_a(new InviteGui(e.gui));
    }
}
